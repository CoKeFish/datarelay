import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  Address,
  Asset,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk'

const proof = JSON.parse(
  readFileSync(process.argv[2] ?? 'contracts/deployments/settlement.json', 'utf8'),
)
const server = new rpc.Server('https://soroban-testnet.stellar.org')
const hex = (x) => Buffer.from(x).toString('hex')
const sha = (x) => createHash('sha256').update(x).digest('hex')
const { contracts, fields, payment } = proof
assert.equal(proof.token, Asset.native().contractId(Networks.TESTNET))
async function get(name) {
  const { hash, ledger, status } = proof.transactions[name]
  const result = await server.getTransaction(hash)
  assert.notEqual(result.status, 'NOT_FOUND', name + ' is outside RPC retention or missing')
  assert.equal(result.ledger, ledger)
  assert.equal(result.status, status)
  const tx = TransactionBuilder.fromXDR(result.envelopeXdr, Networks.TESTNET)
  assert.equal(hex(tx.hash()), hash)
  const fn = tx.operations[0].func.value
  return { result, fn, args: fn.args?.map((a) => scValToNative(a)) }
}
function target(fn, id, method) {
  assert.equal(Address.fromScAddress(fn.contractAddress).toString(), id)
  assert.equal(fn.functionName.toString(), method)
}
for (const [key, instance] of Object.entries(contracts)) {
  const { result, fn } = await get(key + 'Deploy')
  assert.equal(scValToNative(result.returnValue), instance.id)
  assert.equal(hex(fn.executable.wasmHash.value), instance.wasm)
  if (key === 'freight')
    assert.deepEqual(
      fn.constructorArgs.map((a) => scValToNative(a)),
      [contracts.registry.id, proof.token],
    )
}
const batch = await get('publish')
target(batch.fn, contracts.registry.id, 'publish_batch')
assert.equal(batch.args[1].length, Object.keys(fields).length)
const installation = proof.transactions.installFeeds ? await get('installFeeds') : null
if (installation) target(installation.fn, contracts.registry.id, 'install_feeds')
for (const [key, field] of Object.entries(fields)) {
  if (installation) {
    const i = installation.args[1].findIndex((f) => f.name === key)
    assert(i >= 0)
    const rule = installation.args[1][i].rule
    assert.equal(rule.publisher, batch.args[0])
    assert.equal(scValToNative(installation.result.returnValue)[i], BigInt(field.id))
    assert.equal(hex(rule.rule_hash), field.ruleHash)
    assert.equal(rule.category, field.source)
    assert.equal(rule.unit, field.unit)
    assert.equal(rule.decimals, field.decimals)
  } else {
    const registration = await get('register_' + key)
    target(registration.fn, contracts.registry.id, 'register_feed')
    assert.equal(scValToNative(registration.result.returnValue), BigInt(field.feed_id))
    const rule = registration.args[1]
    assert.equal(rule.publisher, batch.args[0])
    assert.equal(hex(rule.rule_hash), field.ruleHash)
    assert.equal(sha(JSON.stringify(field.definition)), field.ruleHash)
    for (const k of ['source', 'category', 'unit', 'decimals'])
      assert.equal(rule[k], field.definition[k])
  }
  const r = batch.args[1].find((item) => item.feed_id === BigInt(field.feed_id))
  assert.equal(hex(r.evidence), field.hash)
  assert.equal(sha(field.evidence), field.hash)
  assert.equal(r.observed_at, BigInt(field.observedAt ?? Math.floor(field.time / 1000)))
  assert.equal(
    r.value,
    BigInt(Math.round(field.value * 10 ** (field.decimals ?? field.definition.decimals))),
  )
  assert.equal(r.seq, BigInt(field.seq ?? 1))
  assert.equal(r.version, field.version ?? 1)
  if (installation) {
    assert.equal(r.start_day, field.startDay)
    assert.equal(r.end_day, field.endDay)
  }
  console.log(key, 'verified against the published data')
}
const paid = await get('settle'),
  repeated = await get('duplicate')
target(paid.fn, contracts.freight.id, 'settle')
target(repeated.fn, contracts.freight.id, 'settle')
assert.deepEqual(paid.args, repeated.args)
const [order] = paid.args
assert.equal(order.id, BigInt(payment.orderId))
assert.equal(order.payer, payment.payer)
assert.equal(order.recipient, payment.recipient)
assert.equal(order.feed_id, BigInt(fields.container.feed_id))
assert.equal(order.seq, BigInt(fields.container.seq ?? 1))
assert.equal(order.version, fields.container.version ?? 1)
assert.equal(hex(order.rule_hash), fields.container.ruleHash)
assert.equal(order.base, BigInt(payment.base))
assert.equal(scValToNative(paid.result.returnValue), BigInt(payment.amount))
assert.equal(BigInt(payment.after) - BigInt(payment.before), BigInt(payment.amount))
assert.equal(payment.afterDuplicate, payment.after)
const failed = repeated.result.diagnosticEventsXdr.find(
  (d) => scValToNative(d.event.body.value.topics[0]) === 'host_fn_failed',
)
assert.deepEqual(scValToNative(failed.event.body.value.topics[1]), { type: 'contract', code: 101 })
console.log(
  'Verified both deployments, three feeds, settlement and duplicate rejection on Stellar Testnet.',
)
