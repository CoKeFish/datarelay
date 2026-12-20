// Pays one freight order on Testnet with a disposable account, then tries to pay it again.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { Address, Contract, rpc } from '@stellar/stellar-sdk'
import { makeTemplate, parseTemplate } from '../src/template.ts'
import {
  describe,
  inspectFeed,
  installContracts,
  installFeeds,
  orderFor,
  publishReadings,
} from './project.mjs'
import {
  assertTestnet,
  fund,
  hex,
  memorySigner,
  query,
  save,
  sha,
  simulate,
  submit,
  submitRejected,
  token,
} from './stellar.mjs'

const load = (path) => JSON.parse(readFileSync(path, 'utf8'))
const proof = { network: 'Testnet', token, contracts: {}, transactions: {}, fields: {}, checks: {} }
const record = ({ label, contractError, ...tx }) => {
  const status = contractError ? 'FAILED' : 'SUCCESS'
  proof.transactions[label] = { ...tx, status, ...(contractError && { contractError }) }
}
/** The receipt keeps the excerpt next to its hash, so that anyone can compare them. */
function recordField(name, field) {
  assert(
    field.excerpt && sha(field.excerpt) === field.evidence,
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

/** Install a throwaway project whose owner and publisher keys are never stored. */
async function disposableProject(reproducible) {
  const owner = memorySigner()
  const publisher = memorySigner()
  const template = makeTemplate('demo', ['container', 'ltl', 'diesel'])
  const project = describe(
    template,
    owner.address,
    publisher.address,
    reproducible ? 'contracts/target/reproducible' : undefined,
  )
  if (reproducible) {
    const hashes = load('contracts/build-hashes.json')
    for (const [name, artifact] of Object.entries(project.contracts))
      assert.equal(artifact.wasm, hashes[name], 'Unexpected Docker build for ' + name)
  }
  await Promise.all([fund(owner.address), fund(publisher.address)])
  await installContracts(project, owner, true, record)
  const feeds = await installFeeds(project, owner, true, record)
  const captures = await publishReadings(project, feeds, publisher, record)
  for (const entry of feeds) {
    const { name } = entry.spec
    recordField(name, (await inspectFeed(project, entry, captures.get(name))).field)
  }
  return project
}
/** Reuse the installed bridge without reading either of its signing identities. */
async function installedProject() {
  const state = load('.stellar/deployments/bridge.json')
  const template = parseTemplate(load('contracts/templates/bridge.json'))
  const project = describe(template, state.owner, state.publisher)
  assert.deepEqual(project.contracts, state.contracts, 'Run oracle:deploy before testing')
  await installContracts(project, { address: state.owner }, false, record)
  for (const tx of state.transactions) record(tx)
  for (const [name, field] of Object.entries(state.fields)) recordField(name, field)
  return project
}

async function expectRejection(payer, label, op, code) {
  const sim = await simulate(payer.address, op)
  assert(rpc.Api.isSimulationError(sim), label + ' should fail')
  assert.match(sim.error, new RegExp('Contract, #' + code + '\\)'))
  proof.checks[label] = { simulationError: code }
  console.log(label, 'rejected during simulation', code)
}
async function settle({ consumer, read, owner }) {
  const payer = memorySigner()
  await fund(payer.address)
  const { id, hash, ruleHash } = proof.fields.container
  const reading = await read('get_latest', { id: BigInt(id) })
  assert(reading && hex(reading.evidence) === hash, 'Run oracle:publish before testing settlement')
  const base = 1000n * 10000000n
  const order = {
    ...orderFor(reading, Buffer.from(ruleHash, 'hex'), 'container', payer.address, owner, base),
    id: 1001n,
    expires_at: BigInt(Math.floor(Date.now() / 1000) + 900),
    max_age: 900n,
  }
  const pay = (changes = {}) => consumer.call('settle', { order: { ...order, ...changes } })
  const balance = () =>
    query(payer.address, new Contract(token).call('balance', new Address(owner).toScVal()))

  const before = await balance()
  await expectRejection(payer, 'wrongCategory', pay({ category: 'ltl' }), 105)
  await expectRejection(payer, 'outsidePeriod', pay({ service_day: reading.end_day + 1 }), 110)
  const accepted = await simulate(payer.address, pay())
  const paid = await submit(payer, pay(), 'settle', record)
  assert.equal(paid, (base * reading.value) / 10000n)
  const after = await balance()
  assert.equal(after - before, paid)
  await expectRejection(payer, 'duplicate', pay(), 101)
  await submitRejected(payer, pay(), accepted, 'duplicate', record)
  assert.equal(proof.transactions.duplicate.contractError, 101)
  const afterDuplicate = await balance()
  assert.equal(afterDuplicate, after)
  const receipt = await query(
    payer.address,
    consumer.call('receipt', { payer: order.payer, id: order.id }),
  )
  assert.equal(receipt.amount, paid)
  assert.equal(hex(receipt.evidence), hash)
  proof.payment = {
    orderId: order.id,
    payer: order.payer,
    recipient: owner,
    base,
    amount: paid,
    settledAt: receipt.settled_at,
    before,
    after,
    afterDuplicate,
  }
  console.log('Verified in stroops', proof.payment)
}

async function main() {
  assert(
    process.argv.length === 2 ||
      (process.argv.length === 3 && ['--installed', '--reproducible'].includes(process.argv[2])),
    'Invalid Testnet demo arguments',
  )
  const installed = process.argv[2] === '--installed'
  const reproducible = process.argv[2] === '--reproducible'
  proof.protocol = (await assertTestnet()).protocolVersion
  const project = await (installed ? installedProject() : disposableProject(reproducible))
  proof.contracts = project.contracts
  await settle(project)
  save(
    reproducible
      ? 'contracts/target/reproducible-proof.json'
      : installed
        ? '.stellar/deployments/settlement.json'
        : 'dist/testnet-proof.json',
    proof,
  )
}
main().catch((error) => {
  console.error(error.message ?? String(error))
  process.exitCode = 1
})
