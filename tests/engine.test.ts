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
