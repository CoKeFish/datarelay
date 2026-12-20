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
assert(['--deploy', '--verify'].includes(mode))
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
  for (const tx of proof.transactions) {
    const record = await server.getTransaction(tx.hash)
    if (record.status === 'NOT_FOUND') console.log(tx.label, 'outside RPC retention or missing')
    else {
      assert.equal(record.status, 'SUCCESS')
      assert.equal(record.ledger, tx.ledger)
    }
  }
  console.log('Verified Testnet code, registry, policy, history and two distinct signatures.')
}
