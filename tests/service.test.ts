import assert from 'node:assert/strict'
import test from 'node:test'
import { contract, Keypair } from '@stellar/stellar-sdk'
import { createService, following, oneAtATime } from '../server/service'
import { buildRule, rpcServer } from '../src/chain'
import { limitsFor, type Origin } from '../src/rule'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

test('reusing an ID reports get_latest separately, never substitutes live or expired data', async (t) => {
  const signer = Keypair.random()
  const origin: Origin = {
    key: 'web',
    web: {
      url: 'https://example.org',
      locator: { kind: 'json', path: ['rate'] },
      decimal: '.',
      divide: 1,
      unit: 'JPY',
    },
  }
  const rule = await buildRule(origin, signer.publicKey(), 'parser', limitsFor(origin, 172), 10800)
  let available = true
  const registry = {
    feed_id: async ({ name }: { name: string }) => ({ result: name.startsWith('v') ? 212n : 211n }),
    get_feed: async () => ({ result: { rule, seq: 4n, version: 1 } }),
    // The registry refuses the reading of now, so the last one it has is shown.
    publish_batch: async () => {
      throw Error('ExcessiveChange')
    },
    get_latest: async () => ({
      result: available
        ? {
            value: 172870000n,
            start_day: 0,
            end_day: 0,
            observed_at: 1234n,
            seq: 5n,
            version: 1,
          }
        : undefined,
    }),
  }
  t.mock.method(contract.Client, 'from', async () => registry)
  t.mock.method(rpcServer, 'getAccount', async () => ({}))
  // The oracle number is made up. On the real network it belongs to someone's oracle.
  t.mock.method(rpcServer, 'getLatestLedger', async () => ({ sequence: 200_000, closeTime: 2000 }))
  const asked = t.mock.method(rpcServer, 'getEvents', async () => ({ events: [] }))
  const service = createService(signer.secret(), 'parser', async () => ({
    time: 2000000,
    value: 173,
    evidence: 'source',
    hash: '11'.repeat(32),
    sample: false,
  }))
  const create = async () =>
    (await service.create({ origins: [origin], minutes: 60, change: 0.25 })).feeds[0]
  const existing = await create()
  assert.equal(existing.id, '211')
  assert.equal(existing.reused, true)
  assert.equal(existing.tx, '')
  assert.ok(asked.mock.callCount() > 0)
  assert.equal(existing.seq, '5')
  assert.equal(existing.confirmed?.value, 172.87)
  assert.equal(existing.observedAt, 1234000)
  assert.equal(existing.reading.value, 173)
  available = false
  const missing = await create()
  assert.equal(missing.confirmed, null)
  assert.equal(missing.observedAt, 0)
  rule.max_delta = limitsFor(origin, 0, null).maxDelta
  assert.equal((await create()).id, '212')
})

test('an oracle that already exists gets the reading of whoever asks, once a minute', async (t) => {
  const signer = Keypair.random()
  const origin: Origin = { key: 'container' }
  const rule = await buildRule(origin, signer.publicKey(), 'parser', limitsFor(origin, 62), 10800)
  let seq = 4n
  const sent: { feed_id: bigint; seq: bigint; value: bigint }[][] = []
  const registry = {
    feed_id: async () => ({ result: 208n }),
    get_feed: async () => ({ result: { rule, seq, version: 1 } }),
    get_latest: async () => ({ result: undefined }),
    publish_batch: async ({ readings }: { readings: (typeof sent)[number] }) => ({
      async signAndSend() {
        sent.push(readings)
        seq += 1n
        return {
          sendTransactionResponse: { hash: 'ab' + seq },
          getTransactionResponse: { status: 'SUCCESS' },
        }
      },
    }),
  }
  t.mock.method(contract.Client, 'from', async () => registry)
  t.mock.method(rpcServer, 'getAccount', async () => ({}))
  const closeTime = Math.floor(Date.now() / 1000) + 60
  t.mock.method(rpcServer, 'getLatestLedger', async () => ({ sequence: 200_000, closeTime }))
  const reading = { value: 62.3, start: '2026-12-16', end: '2026-12-22', evidence: 'source' }
  const hash = '11'.repeat(32)
  const service = createService(signer.secret(), 'parser', async () => ({
    ...reading,
    hash,
    time: Date.now(),
    sample: false,
  }))
  const create = async () =>
    (await service.create({ origins: [origin], minutes: 60, change: 0.25 })).feeds[0]
  const made = await create()
  assert.deepEqual([made.id, made.reused, made.renewed], ['208', true, true])
  assert.deepEqual([made.seq, made.tx], ['5', 'ab5'])
  assert.equal(made.confirmed?.value, 62.3)
  assert.equal(made.confirmed?.start, '2026-12-16')
  assert.deepEqual([sent.length, sent[0][0].value, sent[0][0].seq], [1, 6230n, 5n])
  // Asked again right away, it shows the same publication instead of paying for another.
  const again = await create()
  assert.deepEqual([again.seq, again.tx, sent.length], ['5', 'ab5', 1])
  // Nothing was sent for this request, so the page must not call that reading its own.
  assert.equal(again.renewed, undefined)
  assert.equal(again.confirmed?.value, 62.3)
})

test('whoever only needs the reading in force gets it without a new publication', async (t) => {
  const signer = Keypair.random()
  const origin: Origin = { key: 'container' }
  const rule = await buildRule(origin, signer.publicKey(), 'parser', limitsFor(origin, 62), 259200)
  const now = Math.floor(Date.now() / 1000)
  const period = { start: '2026-12-16', end: '2026-12-22' }
  const day = (iso: string) => Date.parse(iso) / 86400000
  const last = { value: 6230n, start_day: day(period.start), end_day: day(period.end) }
  let observed = now - 3600
  const sent: unknown[] = []
  const registry = {
    feed_id: async () => ({ result: 208n }),
    get_feed: async () => ({ result: { rule, seq: 4n, version: 1 } }),
    get_latest: async () => ({
      result: { ...last, feed_id: 208n, observed_at: BigInt(observed), seq: 4n, version: 1 },
    }),
    publish_batch: async () => ({
      async signAndSend() {
        sent.push(1)
        return {
          sendTransactionResponse: { hash: 'ab' },
          getTransactionResponse: { status: 'SUCCESS' },
        }
      },
    }),
  }
  t.mock.method(contract.Client, 'from', async () => registry)
  t.mock.method(rpcServer, 'getAccount', async () => ({}))
  t.mock.method(rpcServer, 'getLatestLedger', async () => ({ sequence: 9, closeTime: now + 60 }))
  t.mock.method(rpcServer, 'getEvents', async () => ({ events: [] }))
  let value = 62.3
  const ask = async () => {
    const service = createService(signer.secret(), 'parser', async () => ({
      ...period,
      value,
      evidence: 'source',
      hash: '11'.repeat(32),
      time: Date.now(),
      sample: false,
    }))
    const wanted = { origins: [origin], minutes: 1440, change: 0.25, inForce: true }
    return (await service.create(wanted)).feeds[0]
  }
  const made = await ask()
  assert.deepEqual(
    [made.id, made.seq, made.confirmed?.value, made.renewed],
    ['208', '4', 62.3, undefined],
  )
  assert.equal(sent.length, 0)
  // The page says another number now, so the old one is not served.
  value = 63
  assert.equal((await ask()).renewed, true)
  assert.equal(sent.length, 1)
  // The same number, about to expire, is confirmed again.
  value = 62.3
  observed = now - 259000
  assert.equal((await ask()).renewed, true)
  assert.equal(sent.length, 2)
})

test('work asked at once runs one piece at a time, in order', async () => {
  const inTurn = oneAtATime()
  const seen: string[] = []
  const work = (name: string, ms: number) => async () => {
    seen.push(name + ' starts')
    await pause(ms)
    seen.push(name + ' ends')
    return name
  }
  const results = await Promise.all([inTurn(work('round', 30)), inTurn(work('request', 1))])
  assert.deepEqual(results, ['round', 'request'])
  assert.deepEqual(seen, ['round starts', 'round ends', 'request starts', 'request ends'])
})

test('a failure reaches whoever asked and the next in line still runs', async () => {
  const inTurn = oneAtATime()
  const failed = inTurn(async () => {
    throw Error('refused')
  })
  const next = inTurn(async () => 'published')
  await assert.rejects(failed, /refused/)
  assert.equal(await next, 'published')
})

test('the service remembers its feeds, however many others are registered after them', () => {
  const followed = following(3)
  // The first look covers a bounded part of the registry.
  assert.deepEqual(followed.next(5n, 2), [1n, 2n])
  followed.looked(2n, [2n])
  assert.deepEqual(followed.next(5n, 2), [3n, 4n])
  followed.looked(4n, [3n])
  assert.deepEqual(followed.next(5n, 2), [5n])
  followed.looked(5n, [])
  // Nothing new: nothing to look at, and the old feeds keep their turn.
  assert.deepEqual(followed.next(5n), [])
  assert.deepEqual(followed.ids(), [2n, 3n])
  // Hundreds of feeds of strangers do not push them out.
  followed.looked(900n, [])
  assert.deepEqual(followed.ids(), [2n, 3n])
  // Past the limit, the oldest followed feed gives up its place.
  followed.looked(902n, [901n, 902n])
  assert.deepEqual(followed.ids().sort(), [3n, 901n, 902n])
  // A part that did not answer is not counted as seen.
  const again = following()
  again.looked(0n, [])
  assert.deepEqual(again.next(3n), [1n, 2n, 3n])
  // Looking again from the start keeps what is followed.
  followed.restart()
  assert.deepEqual(followed.next(2n), [1n, 2n])
  assert.deepEqual(followed.ids().sort(), [3n, 901n, 902n])
})
