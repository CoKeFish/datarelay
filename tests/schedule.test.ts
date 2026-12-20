import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createSchedule } from '../server/schedule'
import { contract, Keypair } from '@stellar/stellar-sdk'
import { createService } from '../server/service'
import { buildRule, rpcServer, type Observation } from '../src/chain'
import { partStatus, planDeposit } from '../src/deposit'
import { maxAgeSeconds, needsPublication } from '../src/rule'

const expiry = maxAgeSeconds(5)
const start = 1700000000
function reading(seconds: number, seq = 1, value = 91350n): Observation {
  return {
    feed_id: 7n,
    version: 1,
    seq: BigInt(seq),
    observed_at: BigInt(start + seconds),
    value,
    start_day: 0,
    end_day: 0,
    evidence: new Uint8Array(32).fill(seq),
  }
}

test('a day of stable checks sends 24 confirmations after registration and uses 24 credits', () => {
  const clock = createSchedule()
  let last = reading(0)
  let reads = 0
  for (let seconds = 60; seconds <= 86400; seconds += 60) {
    if (!clock.due(7n, last, expiry, start + seconds)) continue
    reads++
    const next = reading(seconds, Number(last.seq) + 1)
    if (clock.shouldSend(last, next, expiry, true)) {
      assert.equal(seconds % 3600, 0)
      last = next
    }
  }
  assert.equal(reads, 288)
  assert.equal(last.seq, 25n)
  const plan = planDeposit(expiry, 1, 'day', 0.12)
  assert.equal(plan.readings, 288)
  assert.equal(plan.parts[0].to, 73)
  const part = {
    ...plan.parts[0],
    claimed: false,
    paid: false,
    approved: false,
    returned: false,
    disputed: false,
    covered: false,
    evidence: '',
  }
  assert.equal(partStatus(part, Number(last.seq)), 'waiting')
  assert.equal(partStatus(part, 73), 'delivered')
})

test('a change publishes on the next check and restarts the heartbeat from that transaction', () => {
  const checks = createSchedule()
  const old = reading(0)
  assert.equal(checks.shouldSend(old, reading(300, 2), expiry, true), false)
  const changed = reading(600, 2, 85000n)
  assert.equal(checks.shouldSend(old, changed, expiry, true), true)
  assert.equal(checks.shouldSend(changed, reading(3600, 3, 85000n), expiry, true), false)
  assert.equal(checks.shouldSend(changed, reading(4200, 3, 85000n), expiry, true), true)
  assert.equal(checks.shouldSend(changed, reading(3900, 3), expiry, true), true)
})

test('initial, expired, new version and new service periods publish even at the same price', () => {
  const old = { ...reading(0), start_day: 1, end_day: 7 }
  const next = { ...reading(300, 2), start_day: 1, end_day: 7 }
  assert.equal(needsPublication(undefined, next, expiry), true)
  assert.equal(needsPublication(old, next, expiry), false)
  assert.equal(needsPublication(old, { ...next, start_day: 8, end_day: 14 }, expiry), true)
  assert.equal(needsPublication(old, { ...next, end_day: 8 }, expiry), true)
  assert.equal(needsPublication(old, { ...next, version: 2 }, expiry), true)
  assert.throws(() => needsPublication(old, { ...next, observed_at: old.observed_at }, expiry))
  assert.equal(needsPublication(reading(0), reading(599, 2), 900), false)
  assert.equal(needsPublication(reading(0), reading(600, 2), 900), true)
})

test('a failed read never moves the clock and a manual check cannot delay the next scheduled poll', () => {
  const clock = createSchedule()
  const old = reading(0)
  assert.equal(clock.due(7n, old, expiry, start + 300), true)
  // A read failure leaves the check due and never fabricates a new timestamp.
  assert.equal(clock.due(7n, old, expiry, start + 350), true)
  assert.equal(clock.shouldSend(old, reading(350, 2), expiry, false), false)
  assert.equal(clock.due(7n, old, expiry, start + 360), true)
  assert.equal(clock.shouldSend(old, reading(360, 2), expiry, true), false)
  assert.equal(clock.due(7n, old, expiry, start + 380), false)
  assert.equal(clock.due(7n, undefined, expiry, start + 380), true)
  assert.equal(clock.due(7n, reading(60, 2), expiry, start + 380), true)
  clock.retain([])
  assert.equal(clock.due(7n, old, expiry, start + 380), true)
  assert.equal(createSchedule().shouldSend(old, reading(380, 2), expiry, true), false)
  assert.equal(clock.due(7n, old, expiry, start + 3600), true)
})

test('the service submits only changes and due heartbeats, including for manual refreshes', async (t) => {
  const signer = Keypair.random()
  const rule = await buildRule(
    { key: 'xlm' },
    signer.publicKey(),
    'parser',
    { min: 0n, max: 2000000n, maxDelta: 1000000n },
    expiry,
  )
  let seconds = start
  let last: Observation | undefined
  let value = 0.1
  let writes = 0
  let checks = 0
  const registry = {
    install_feeds: async () => ({ result: [1n] }),
    feed_count: async () => ({ result: 1n }),
    get_feed: async () => ({ result: { rule, seq: last?.seq ?? 0n, version: 1, paused: false } }),
    get_latest: async () => ({ result: last }),
    publish_batch: async ({ readings }: { readings: Observation[] }) => ({
      signAndSend: async () => {
        assert.equal(readings.length, 1)
        assert.equal(readings[0].seq, (last?.seq ?? 0n) + 1n)
        last = readings[0]
        writes++
        return { sendTransactionResponse: { hash: 'tx' + writes } }
      },
    }),
  }
  t.mock.method(Date, 'now', () => seconds * 1000)
  t.mock.method(contract.Client, 'from', async () => registry)
  t.mock.method(rpcServer, 'getAccount', async () => ({}))
  t.mock.method(rpcServer, 'getLatestLedger', async () => ({ closeTime: seconds }))
  const service = createService(signer.secret(), 'parser', async () => {
    checks++
    if (value < 0) throw Error('offline')
    return { time: Date.now(), value, evidence: 'price', hash: 'ab'.repeat(32), sample: false }
  })
  assert.deepEqual((await service.tick()).published, ['1'])
  seconds += 300
  assert.deepEqual((await service.tick()).unchanged, ['1'])
  assert.deepEqual((await service.tick()).unchanged, [])
  assert.equal(checks, 2)
  const manual = await service.publishNow(1n)
  assert.equal(manual.unchanged, true)
  assert.equal(manual.observedAt, start * 1000)
  assert.equal(manual.seq, '1')
  assert.equal(manual.tx, '')
  assert.equal(writes, 1)
  seconds += 300
  value = 0.11
  assert.deepEqual((await service.tick()).published, ['1'])
  seconds += 3600
  value = -1
  assert.deepEqual((await service.tick()).unreachable, ['1'])
  assert.equal(writes, 2)
  value = 0.11
  assert.deepEqual((await service.tick()).published, ['1'])
  assert.equal(writes, 3)
})
