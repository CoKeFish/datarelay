// Deploy a separate Studio contract. No changes to the registry or its feeds.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { Contract, contract, rpc } from '@stellar/stellar-sdk'
import {
  assertTestnet,
  fund,
  install,
  instance,
  memorySigner,
  query,
  save,
  server,
  sha,
  simulate,
  submit,
  stringify,
} from './stellar.mjs'
const load = (path) => JSON.parse(readFileSync(path, 'utf8'))
const registry = load('contracts/deployments/bridge.json').contracts.registry.id
const path = 'contracts/deployments/studio.json'
const mode = process.argv[2]
assert(['--deploy', '--example', '--verify'].includes(mode))
await assertTestnet()
const id = 208n
const at = async (address) => {
  const bytes = await server.getContractWasmByContractId(address)
  const spec = contract.Spec.fromWasm(bytes)
  return {
    hash: sha(bytes),
    call: (fn, args = {}) => new Contract(address).call(fn, ...spec.funcArgsToScVals(fn, args)),
  }
}
if (mode === '--deploy') {
  const owner = memorySigner()
  const signers = Array.from({ length: 3 }, () => memorySigner())
  const studio = instance('studio', 'studio', owner.address)
  const example = { owner: owner.address, id }
  const transactions = []
  const record = (tx) => transactions.push(tx)
  const read = (fn, args = {}) => query(owner.address, studio.call(fn, args))
  const primary = await at(registry)
  const feed = await query(owner.address, primary.call('get_feed', { id }))
  const reading = await query(owner.address, primary.call('get_latest', { id }))
  assert.equal(feed.rule.category, 'container')
  assert(reading, 'No current carrier reading')
  await Promise.all([owner, ...signers].map((a) => fund(a.address)))
  await install(studio, owner, { registry }, true, record)
  assert.equal(await read('registry'), registry)
  const policy = {
    feeds: [id],
    versions: [feed.version],
    tolerance: 0n,
    minimum: 0n,
    maximum: 10000n,
    max_age: feed.rule.max_age,
    skew: 3600n,
    publishers: signers.map((a) => a.address),
    threshold: 2,
  }
  const revision = await submit(
    owner,
    studio.call('configure', { ...example, expected: 0, policy }),
    'configure',
    record,
  )
  assert.equal(revision, 1)
  const candidate = { revision, sequences: [reading.seq], value: reading.value }
  const vote = (signer) => studio.call('vote', { ...example, publisher: signer.address, candidate })
  const check = () => read('get_latest', { ...example, revision })
  assert((await check()) == null)
  const rejected = async (signer, code) => {
    const simulation = await simulate(signer.address, vote(signer))
    assert(rpc.Api.isSimulationError(simulation))
    assert(simulation.error.includes('#' + code + ')'), simulation.error)
  }
  await rejected(owner, 204)
  assert.equal(await submit(signers[0], vote(signers[0]), 'first', record), 1)
  assert((await check()) == null)
  await rejected(signers[0], 206)
  assert.equal(await submit(signers[1], vote(signers[1]), 'second', record), 2)
  const accepted = await check()
  assert.equal(accepted.value, reading.value)
  assert.equal(accepted.seq, reading.seq)
  assert((await read('get_latest', { ...example, revision: 2 })) == null)
  const proof = {
    network: 'Testnet',
    registry,
    contract: studio.id,
    wasm: studio.hash,
    example,
    policy,
    candidate,
    transactions,
    simulationErrors: { unlisted: 204, duplicate: 206 },
    note: 'Three disposable keys controlled by one test runner. Two signed votes released the recorded sequence. No keys were retained.',
  }
  save('contracts/target/studio-proof.json', proof)
  console.log('Verified 2 of 3 on Testnet. Saved contracts/target/studio-proof.json')
} else if (mode === '--example') {
  // The policy that the app opens with, on two oracles that the service keeps updated:
  //   node scripts/studio.mjs --example <primary id> <reference id>
  // It first releases one reading with two of three signatures. Then it drops them, because
  // a signature covers a single reading, and lets the two sources check each other.
  const feeds = process.argv.slice(3, 5).map(BigInt)
  assert.equal(feeds.length, 2, 'Name the primary oracle and the reference')
  const studio = await at(load(path).contract)
  const owner = memorySigner()
  const signers = Array.from({ length: 3 }, () => memorySigner())
  const example = { owner: owner.address, id: feeds[0] }
  const transactions = []
  const record = (tx) => transactions.push(tx)
  await Promise.all([owner, ...signers].map((a) => fund(a.address)))
  const read = (fn, args = {}) => query(owner.address, studio.call(fn, args))
  const primary = await at(registry)
  const ask = (fn) =>
    Promise.all(feeds.map((feed) => query(owner.address, primary.call(fn, { id: feed }))))
  const rules = await ask('get_feed')
  // Prices in dollars with six decimals. The two can differ by 0.003 dollars.
  for (const { rule } of rules) assert.deepEqual([rule.unit, rule.decimals], ['USD', 6])
  const checks = {
    feeds,
    versions: rules.map((feed) => feed.version),
    tolerance: 3_000n,
    minimum: 10_000n,
    maximum: 1_000_000n,
    max_age: rules[0].rule.max_age,
    skew: rules[0].rule.max_age,
  }
  const configure = (expected, policy) =>
    submit(owner, studio.call('configure', { ...example, expected, policy }), 'configure', record)
  const signed = { ...checks, publishers: signers.map((a) => a.address), threshold: 2 }
  assert.equal(await configure(0, signed), 1)
  const readings = await ask('get_latest')
  const candidate = {
    revision: 1,
    sequences: readings.map((reading) => reading.seq),
    value: readings[0].value,
  }
  for (const [i, signer] of signers.slice(0, 2).entries()) {
    const vote = studio.call('vote', { ...example, publisher: signer.address, candidate })
    assert((await read('get_latest', { ...example, revision: 1 })) == null)
    assert.equal(await submit(signer, vote, ['first', 'second'][i], record), i + 1)
  }
  assert.equal((await read('get_latest', { ...example, revision: 1 })).value, candidate.value)
  const policy = { ...checks, publishers: [], threshold: 0 }
  assert.equal(await configure(1, policy), 2)
  assert(await read('get_latest', { ...example, revision: 2 }), 'The two sources do not agree')
  save('contracts/target/studio-example.json', {
    example,
    revision: 2,
    policy,
    signed: { policy: signed, candidate },
    transactions,
    note: 'One test runner controlled the owner and the three publishers. No keys were retained.',
  })
  console.log('Saved contracts/target/studio-example.json. Copy it under "live" in ' + path)
} else {
  const proof = load(path)
  const studio = await at(proof.contract)
  assert.equal(studio.hash, proof.wasm)
  assert.equal(proof.registry, registry)
  const { owner } = proof.example
  const read = (fn, args = {}) => query(owner, studio.call(fn, args))
  const args = { owner, id: BigInt(proof.example.id) }
  assert.equal(await read('registry'), registry)
  const config = await read('config', args)
  const round = await read('round', args)
  assert.deepEqual(JSON.parse(stringify(config.policy)), proof.policy)
  assert.equal(config.revision, proof.candidate.revision)
  assert.deepEqual(JSON.parse(stringify(round.candidate)), proof.candidate)
  assert.deepEqual(round.voters, proof.policy.publishers.slice(0, 2))
  const history = await read('history', args)
  assert.deepEqual(
    history.map((entry) => entry.votes),
    [0, 1, 2],
  )
  // The example of the app keeps its signatures in the history and no longer needs them.
  const { live } = proof
  const shown = { owner: live.example.owner, id: BigInt(live.example.id) }
  const current = await read('config', shown)
  assert.deepEqual(JSON.parse(stringify(current.policy)), live.policy)
  assert.equal(current.revision, live.revision)
  const changes = await read('history', shown)
  assert.deepEqual(
    changes.map((entry) => entry.votes),
    [0, 1, 2, 0],
  )
  const now = await read('get_latest', { ...shown, revision: live.revision })
  console.log('The example of the app is', now ? 'accepted now at ' + now.value : 'withheld now')
  for (const tx of [...proof.transactions, ...live.transactions]) {
    const record = await server.getTransaction(tx.hash)
    if (record.status === 'NOT_FOUND') console.log(tx.label, 'outside RPC retention or missing')
    else {
      assert.equal(record.status, 'SUCCESS')
      assert.equal(record.ledger, tx.ledger)
    }
  }
  console.log('Verified Testnet code, registry, policy, history and two distinct signatures.')
}
