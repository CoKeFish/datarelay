import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { exampleUrl } from '../src/recipe'
import {
  dayNumber,
  definition,
  isDue,
  heartbeatSeconds,
  limitsFor,
  maxAgeSeconds,
  monthlyFees,
  refreshSeconds,
  rulePreimage,
  scaled,
  toObservation,
  type Origin,
} from '../src/rule'
import { defaultField } from '../src/template'

const web = (unit = 'EUR', path = ['rates', 'EUR']): Origin => ({
  key: 'web',
  web: { url: exampleUrl, locator: { kind: 'json', path }, decimal: '.', divide: 1, unit },
})
test('decimal readings become exact integers or are refused', () => {
  assert.equal(scaled(62.3, 2), 6230n)
  assert.equal(scaled(-2.4, 1), -24n)
  assert.equal(scaled(0.93423, 6), 934230n)
  assert.throws(() => scaled(0.1234567, 6), /decimal places/)
  assert.throws(() => scaled(1e12, 6), /decimal places/)
})
test('observations carry service days and seconds', () => {
  assert.equal(dayNumber('1970-01-02'), 1)
  const reading = { value: 62.3, evidence: 'x', time: 5999, sample: false, start: '1970-01-02' }
  assert.deepEqual(toObservation(reading, 2), {
    value: 6230n,
    observed_at: 5n,
    start_day: 1,
    end_day: 0,
  })
})
test('a preset published from the browser has the limits of its template', () => {
  const { min, max, maxDelta } = defaultField('container')
  assert.deepEqual(limitsFor({ key: 'container' }, 62.3), {
    min: BigInt(min),
    max: BigInt(max),
    maxDelta: BigInt(maxDelta),
  })
})
test('a field without a preset may move a quarter of its first approved value', () => {
  assert.equal(limitsFor(web(), -2).maxDelta, 500_000n)
  assert.equal(limitsFor(web(), -2, 1).maxDelta, 2_000_000n)
  // A sale can end at any price, so its owner can accept any change.
  assert.equal(limitsFor(web(), 59700, null).maxDelta, limitsFor(web(), 0, null).maxDelta)
  assert.notEqual(
    rulePreimage(web(), ''),
    rulePreimage({ key: 'web', web: { ...web().web!, divide: 100 } }, ''),
  )
})
test('a rounded percentage never opts a web field out of change protection', () => {
  for (const value of [0, 0.000001, -0.000001, 0.000003]) {
    const limits = limitsFor(web(), value, 0.25)
    assert.equal(limits.maxDelta, 0n)
    assert.equal(limitsFor(web(), value, null).maxDelta, limits.max - limits.min)
  }
  assert.equal(limitsFor(web(), 0.000004).maxDelta, 1n)
  assert.equal(limitsFor(web(), 0.000001, 1).maxDelta, 1n)
  assert.equal(limitsFor(web(), 100).maxDelta, 25_000_000n)
})
test('unit labels become valid contract symbols', () => {
  const unit = (label: string) => definition(web(label)).unit
  assert.deepEqual(['%', 'USD/gal', '°C', '', '€'].map(unit), [
    'percent',
    'USD_gal',
    'C',
    'unitless',
    'unitless',
  ])
})
test('the rule hash of a preset matches the one already on Testnet', async () => {
  const digest = async (text: string | Buffer) =>
    Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(text))).toString('hex')
  const parser = readFileSync('server/extract.ts', 'utf8').replaceAll('\r\n', '\n')
  const deployed = JSON.parse(readFileSync('contracts/deployments/bridge.json', 'utf8'))
  const preimage = rulePreimage({ key: 'container' }, await digest(parser))
  assert.equal(await digest(preimage), deployed.fields.container.ruleHash)
})
test('two fields of one address commit to different rules', () => {
  assert.notEqual(rulePreimage(web(), ''), rulePreimage(web('EUR', ['rates', 'GBP']), ''))
})
test('new rules distinguish check cadence, heartbeat and expiry while retaining old cadences', () => {
  for (const [minutes, confirmation, expiry] of [
    [5, 60, 70],
    [15, 60, 90],
    [60, 120, 180],
    [360, 720, 1080],
    [1440, 2880, 4320],
  ]) {
    assert.equal(maxAgeSeconds(minutes), expiry * 60)
    assert.equal(refreshSeconds(maxAgeSeconds(minutes)), minutes * 60)
    assert.equal(heartbeatSeconds(maxAgeSeconds(minutes)), confirmation * 60)
    const old = minutes * 180
    assert.equal(refreshSeconds(old), minutes * 60)
    assert.equal(heartbeatSeconds(old), minutes * 120)
    assert.ok(heartbeatSeconds(old) < old)
  }
})

test('a feed is due when the clock wakes the service at its interval', () => {
  const fiveMinutes = maxAgeSeconds(5)
  // The last round read the page a few seconds after it woke, so less than 300 s have passed.
  assert.equal(isDue(291, fiveMinutes), true)
  assert.equal(isDue(200, fiveMinutes), false)
  const hourly = maxAgeSeconds(60)
  assert.equal(isDue(3590, hourly), true)
  assert.equal(isDue(3300, hourly), false)
  // A feed that was never checked.
  assert.equal(isDue(Infinity, hourly), true)
})

test('the fees of a month follow the interval and the number of values', () => {
  // One value every hour: 720 updates.
  assert.equal(Math.round(monthlyFees(60)), 81)
  assert.equal(Math.round(monthlyFees(5)), 968)
  assert.equal(monthlyFees(24 * 60).toFixed(1), '3.4')
  assert.equal(monthlyFees(60, 3), 3 * monthlyFees(60))
})
