// Testnet only. Fresh accounts exist in memory for this run. No wallet or secret files.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  contract,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk'
import { extract } from '../server/extract.ts'
import { sources } from '../src/sources.ts'
import { fund, hex, instance, save } from './stellar.mjs'

const networkPassphrase = Networks.TESTNET
const server = new rpc.Server('https://soroban-testnet.stellar.org')
const admin = Keypair.random(),
  publisher = Keypair.random(),
  payer = Keypair.random()
const token = Asset.native().contractId(networkPassphrase)
const sha = (x) => createHash('sha256').update(x).digest()
const native = (value) => scValToNative(value)
const proof = { network: 'Testnet', token, contracts: {}, transactions: {}, fields: {}, checks: {} }
const stringify = (obj) =>
  JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n'
const files = ['registry', 'freight'].map((name) => {
  const wasm = readFileSync('contracts/target/wasm32v1-none/release/datarelay_' + name + '.wasm')
  return { name, wasm, spec: contract.Spec.fromWasm(wasm) }
})
async function transaction(signer, operations) {
  const account = await server.getAccount(signer.publicKey())
  const builder = new TransactionBuilder(account, { fee: '1000', networkPassphrase })
  for (const op of operations) builder.addOperation(op)
  return builder.setTimeout(180).build()
}
async function send(label, signer, tx, expected = 'SUCCESS') {
  tx.sign(signer)
  const hash = Buffer.from(tx.hash()).toString('hex')
  console.log('Submitting', label, hash)
  const submitted = await server.sendTransaction(tx)
  if (!['PENDING', 'DUPLICATE'].includes(submitted.status))
    throw Error(
      label + ' submission ' + submitted.status + ' ' + submitted.errorResult?.result?.type,
    )
  for (let i = 0; i < 45; i++) {
    await wait(1100)
    const result = await server.getTransaction(hash)
    if (result.status === 'NOT_FOUND') continue
    console.log(label, result.status, hash)
    assert.equal(result.status, expected, label)
    proof.transactions[label] = { hash, ledger: result.ledger, status: result.status }
    if (label === 'duplicate') {
      const failed = result.diagnosticEventsXdr?.find(
        (d) => native(d.event.body.value.topics[0]) === 'host_fn_failed',
      )
      const error = failed && native(failed.event.body.value.topics[1])
      assert.deepEqual(error, { type: 'contract', code: 101 })
      proof.transactions[label].contractError = error.code
    }
    return result.returnValue ? native(result.returnValue) : undefined
  }
  throw Error('Unconfirmed transaction ' + hash)
}
async function simulate(signer, op) {
  const tx = await transaction(signer, [op])
  const sim = await server.simulateTransaction(tx)
  return { tx, sim }
}
async function execute(label, signer, op) {
  const { tx, sim } = await simulate(signer, op)
  if (rpc.Api.isSimulationError(sim)) throw Error(label + ' ' + sim.error)
  return send(label, signer, rpc.assembleTransaction(tx, sim).build())
}
async function deploy(file, args) {
  const { name, wasm, spec } = file
  const wasmHash = await execute(name + 'Upload', admin, Operation.uploadContractWasm({ wasm }))
  assert.equal(Buffer.from(wasmHash).toString('hex'), sha(wasm).toString('hex'))
  const id = await execute(
    name + 'Deploy',
    admin,
    Operation.createCustomContract({
      address: new Address(admin.publicKey()),
      wasmHash,
      constructorArgs: spec.funcArgsToScVals('__constructor', args),
    }),
  )
  const instance = new Contract(id)
  proof.contracts[name] = { id, wasm: sha(wasm).toString('hex') }
  console.log(name, id)
  return { id, call: (fn, params) => instance.call(fn, ...spec.funcArgsToScVals(fn, params)) }
}
async function query(op, signer = admin) {
  const { sim } = await simulate(signer, op)
  if (rpc.Api.isSimulationError(sim)) throw Error(sim.error)
  return native(sim.result.retval)
}
async function expectRejection(label, op, code) {
  const { sim } = await simulate(payer, op)
  assert(rpc.Api.isSimulationError(sim), label + ' should fail')
  assert.match(sim.error, new RegExp('Contract, #' + code + '\\)'))
  proof.checks[label] = { simulationError: code }
  console.log(label, 'rejected during simulation', code)
}
const day = (s) => (s ? Math.floor(Date.parse(s + 'T00:00:00Z') / 86400000) : 0)
async function main() {
  const network = await server.getNetwork()
  assert.equal(network.passphrase, networkPassphrase)
  proof.protocol = network.protocolVersion
  const keys = ['container', 'ltl', 'diesel']
  const captures = await Promise.all(keys.map((k) => extract(k)))
  console.log(
    'Web readings',
    captures.map((c) => c.value),
  )
  const response = await fetch('https://friendbot.stellar.org/?addr=' + admin.publicKey(), {
    signal: AbortSignal.timeout(45000),
  })
  if (!response.ok) throw Error('Testnet Friendbot returned ' + response.status)
  for (let i = 0; i < 30; i++) {
    try {
      await server.getAccount(admin.publicKey())
      break
    } catch {
      await wait(1000)
    }
  }
  const accounts = [publisher, payer].map((signer, i) =>
    Operation.createAccount({
      destination: signer.publicKey(),
      startingBalance: i ? '1500' : '50',
    }),
  )
  await send('accounts', admin, await transaction(admin, accounts))
  const registry = await deploy(files[0], { admin: admin.publicKey() })
  const freight = await deploy(files[1], { registry: registry.id, token })
  const readings = []
  const parserSha = sha(readFileSync('server/extract.ts')).toString('hex')
  for (const [i, key] of keys.entries()) {
    const capture = captures[i]
    const definition = {
      source: sources[key].url,
      category: key,
      unit: key === 'diesel' ? 'usd_gal' : 'percent',
      decimals: sources[key].digits,
      parserSha,
    }
    const hash = sha(JSON.stringify(definition))
    const { parserSha: ignored, ...metadata } = definition
    const rule = {
      ...metadata,
      publisher: publisher.publicKey(),
      rule_hash: hash,
      min: 0n,
      max: key === 'diesel' ? 100000n : 10000n,
      max_age: 3600n,
      max_delta: 1000n,
    }
    const feed_id = await execute(
      'register_' + key,
      admin,
      registry.call('register_feed', { owner: admin.publicKey(), rule }),
    )
    const value = BigInt(Math.round(capture.value * 10 ** rule.decimals))
    readings.push({
      feed_id,
      version: 1,
      seq: 1n,
      value,
      observed_at: BigInt(Math.floor(capture.time / 1000)),
      start_day: day(capture.start),
      end_day: day(capture.end),
      evidence: Buffer.from(capture.hash, 'hex'),
    })
    proof.fields[key] = { feed_id, definition, ruleHash: hash.toString('hex'), ...capture }
  }
  await execute(
    'publish',
    publisher,
    registry.call('publish_batch', { publisher: publisher.publicKey(), readings }),
  )
  for (const reading of readings) {
    const latest = await query(registry.call('get_latest', { id: reading.feed_id }))
    assert.equal(latest.value, reading.value)
    assert.equal(Buffer.from(latest.evidence).toString('hex'), reading.evidence.toString('hex'))
  }
  await settle(freight, readings[0], admin.publicKey())
  mkdirSync('dist', { recursive: true })
  writeFileSync('dist/testnet-proof.json', stringify(proof))
}

// Reuse the installed bridge without accessing either deployment identity.
// Only a disposable Testnet payer signs. The template owner receives test XLM.
async function installed() {
  const network = await server.getNetwork()
  assert.equal(network.passphrase, networkPassphrase)
  proof.protocol = network.protocolVersion
  const state = JSON.parse(readFileSync('.stellar/deployments/bridge.json', 'utf8'))
  const registry = instance('bridge', 'registry', state.owner)
  const freight = instance('bridge', 'freight', state.owner)
  for (const file of [registry, freight]) {
    const actual = await server.getContractWasmByContractId(file.id)
    assert.equal(sha(actual).toString('hex'), file.hash)
    assert.equal(file.id, state.contracts[file.name].id)
  }
  proof.contracts = state.contracts
  for (const item of state.transactions)
    proof.transactions[item.label] = { ...item, status: 'SUCCESS' }
  for (const [name, field] of Object.entries(state.fields)) {
    assert(
      field.excerpt && sha(field.excerpt).toString('hex') === field.evidence,
      'Publish fresh readings before testing settlement',
    )
    proof.fields[name] = {
      ...field,
      feed_id: field.id,
      hash: field.evidence,
      evidence: field.excerpt,
      value: Number(field.value) / 10 ** field.decimals,
    }
  }
  const field = state.fields.container
  await fund(payer.publicKey())
  assert.deepEqual(await query(freight.call('settings'), payer), { registry: registry.id, token })
  const r = await query(registry.call('get_latest', { id: BigInt(field.id) }), payer)
  assert(
    r && String(r.seq) === field.seq && hex(r.evidence) === field.evidence,
    'Run oracle:publish before testing settlement',
  )
  await settle(freight, r, state.owner)
  save('.stellar/deployments/settlement.json', proof)
}
async function settle(freight, first, recipient) {
  const order = {
    id: 1001n,
    payer: payer.publicKey(),
    recipient,
    feed_id: first.feed_id,
    version: first.version,
    seq: first.seq,
    rule_hash: Buffer.from(proof.fields.container.ruleHash, 'hex'),
    category: 'container',
    service_day: first.start_day,
    base: 1000n * 10000000n,
    cap: 1000n * 10000000n,
    expires_at: BigInt(Math.floor(Date.now() / 1000) + 900),
    max_age: 900n,
  }
  const pay = (changes = {}) => freight.call('settle', { order: { ...order, ...changes } })
  const balance = () =>
    query(new Contract(token).call('balance', new Address(order.recipient).toScVal()), payer)
  const before = await balance()
  await expectRejection('wrongCategory', pay({ category: 'ltl' }), 105)
  await expectRejection('outsidePeriod', pay({ service_day: first.end_day + 1 }), 110)
  const expected = (order.base * first.value) / 10000n
  const { tx, sim } = await simulate(payer, pay())
  if (rpc.Api.isSimulationError(sim)) throw Error(sim.error)
  assert.equal(native(sim.result.retval), expected)
  const paid = await send('settle', payer, rpc.assembleTransaction(tx, sim).build())
  assert.equal(paid, expected)
  const after = await balance()
  assert.equal(after - before, paid)
  await expectRejection('duplicate', pay(), 101)
  // Submit the same call with a fresh account sequence and the original execution
  // budget. This records the rejection on Testnet instead of stopping at simulation.
  const retry = await transaction(payer, [pay()])
  await send('duplicate', payer, rpc.assembleTransaction(retry, sim).build(), 'FAILED')
  const finalBalance = await balance()
  assert.equal(finalBalance, after)
  const receipt = await query(freight.call('receipt', { payer: order.payer, id: order.id }), payer)
  assert.equal(receipt.amount, paid)
  assert.equal(Buffer.from(receipt.evidence).toString('hex'), proof.fields.container.hash)
  proof.payment = {
    orderId: order.id,
    payer: order.payer,
    recipient: order.recipient,
    base: order.base,
    amount: paid,
    settledAt: receipt.settled_at,
    before,
    after,
    afterDuplicate: finalBalance,
  }
  console.log('Verified in stroops', proof.payment)
}
const run = process.argv[2] === '--installed' ? installed : main
run().catch((error) => {
  console.error(
    error.code,
    error.message ?? String(error),
    error.stack
      ?.split('\n')
      .filter((l) => l.includes('scripts/testnet'))
      .join('\n'),
  )
  process.exitCode = 1
})
