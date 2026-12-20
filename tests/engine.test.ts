import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { before, test } from 'node:test'
import type * as Engine from '../src/engine'
import type { Reading } from '../src/sources'

// Vite injects these values in the browser build.
let engine: typeof Engine
before(async () => {
  const wasm = readFileSync('crates/target/wasm32-unknown-unknown/release/datarelay_browser.wasm')
  Object.assign(globalThis, {
    location: { protocol: 'http:' },
    __CORE_WASM__: wasm.toString('base64'),
  })
  engine = await import('../src/engine')
})
const now = Date.parse('2026-12-24T12:00:00Z')
const rate = (value: number, start: string, end: string, time = now): Reading => ({
  value,
  start,
  end,
  time,
  evidence: String(value),
  sample: false,
})
const thisWeek = rate(40.82, '2026-12-23', '2026-12-29', now - 5 * 86400000)
const nextWeek = rate(41.5, '2026-12-30', '2027-01-05')

test('an order uses the rate of its service day after the source moves on', () => {
  const feed = engine.makeFeed({ key: 'ltl' }, 'LTL', 1440, thisWeek)
  feed.readings = engine.withReading(nextWeek, feed.readings)
  const pay = (day: string) => engine.quote(feed, 'ltl', day, '1000', false, now)
  assert.deepEqual(pay('2026-12-24'), { amount: 4_082_000_000n, code: 0 })
  assert.deepEqual(pay('2026-12-30'), { amount: 4_150_000_000n, code: 0 })
  assert.equal(pay('2027-01-06').code, 110)
})
test('a feed that nobody checks stops paying, even for a known week', () => {
  const feed = engine.makeFeed({ key: 'ltl' }, 'LTL', 1440, thisWeek)
  assert.equal(engine.quote(feed, 'ltl', '2026-12-24', '1000', false, now).code, 109)
})
test('frequent refreshes never push out the rate of an earlier week', () => {
  let readings = [thisWeek]
  for (let i = 0; i < 200; i++) readings = engine.withReading({ ...nextWeek, time: i }, readings)
  assert.equal(readings.length, 31)
  assert.equal(readings.at(-1), thisWeek)
})
test('amounts accept cents and reject anything else', () => {
  assert.equal(engine.tokenUnits('0.01'), 100_000n)
  for (const bad of ['', '-1', '1.234', '1e3', '1000000.01'])
    assert.equal(engine.tokenUnits(bad), 0n)
})

test('online workspaces start empty and a registered oracle still needs its first transaction', () => {
  assert.deepEqual(engine.seed(), { feeds: [], logs: [], paid: [] })
  const feed = engine.makeFeed({ key: 'ltl' }, 'LTL', 1440, thisWeek)
  assert.equal(engine.isPublished(feed), false)
  feed.chain = {
    id: '60',
    registry: 'registry',
    publisher: 'browser',
    owner: 'browser',
    ruleHash: 'hash',
    seq: '0',
    observedAt: thisWeek.time,
    tx: '',
    version: 1,
  }
  assert.equal(engine.isPublished(feed), false)
  feed.chain.seq = '1'
  assert.equal(engine.isPublished(feed), false)
  feed.chain.tx = 'confirmed'
  assert.equal(engine.isPublished(feed), true)
  feed.readings = [nextWeek]
  assert.equal(engine.isPublished(feed), false)
  // A successful check may match an earlier publication without extending its lifetime.
  feed.chain.checkedAt = nextWeek.time
  assert.equal(engine.isPublished(feed), true)
  assert.equal(engine.quote(feed, 'ltl', '2026-12-30', '1000', false, now).code, 109)
  feed.chain.checkedAt = undefined
  feed.chain.publisher = 'service'
  assert.equal(engine.isPublished(feed), true)
  assert.equal(engine.quote(feed, 'ltl', '2026-12-30', '1000', false, now).code, 109)
  feed.chain.observedAt = now
  assert.equal(engine.quote(feed, 'ltl', '2026-12-30', '1000', false, now).code, 0)
})

test('an upgrade preserves user drafts and live upgrades of starter oracles', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const sample = engine.makeFeed(
    { key: 'ltl' },
    'Sample',
    1440,
    { ...thisWeek, sample: true },
    {},
    'a47b0c01',
  )
  const upgraded = engine.makeFeed({ key: 'ltl' }, 'Live', 1440, thisWeek, {}, 'a47b0c02')
  const draft = { ...sample, id: 'custom' }
  const data = {
    feeds: [sample, upgraded, draft],
    logs: [engine.event(sample, 'Sample loaded', ''), engine.event(draft, 'Oracle created', '')],
    paid: [],
  }
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => JSON.stringify(data) },
    })
    const restored = engine.restore()
    assert.deepEqual(
      restored.feeds.map((f) => f.id),
      [upgraded.id, draft.id],
    )
    assert.deepEqual(
      restored.logs.map((l) => l.id),
      [draft.id],
    )
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
