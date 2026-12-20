import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  carrierRate,
  checkRule,
  compareRate,
  directReading,
  supportsCheck,
} from '../src/source-check'
import { dayNumber, definition } from '../src/rule'
import { sources } from '../src/sources'
import { fields } from '../contracts/deployments/reproducible.json'

const { container, ltl } = fields
const source = carrierRate('container', container.excerpt)
const chain = {
  id: '8',
  owner: 'owner',
  publisher: 'service',
  ruleHash: container.ruleHash,
  registry: 'registry',
  version: 1,
  seq: '2',
  observedAt: 0,
  tx: '',
}
const feed = {
  owner: 'owner',
  seq: 2n,
  version: 1,
  paused: false,
  rule: {
    ...definition({ key: 'container' }),
    publisher: 'service',
    rule_hash: new Uint8Array(32),
    min: 0n,
    max: 10000n,
    max_age: 1000n,
    max_delta: 100n,
  },
}
const reading = {
  feed_id: 8n,
  version: 1,
  seq: 2n,
  value: BigInt(Math.round(container.value * 100)),
  observed_at: 10n,
  start_day: container.startDay,
  end_day: container.endDay,
  evidence: new Uint8Array(32),
}

test('the independent carrier reader distinguishes categories, periods and hundredths', () => {
  const text = container.excerpt + '\n' + ltl.excerpt
  assert.deepEqual(carrierRate('container', text), source)
  assert.equal(carrierRate('ltl', text).value, ltl.value)
  assert.equal(dayNumber(source.start), reading.start_day)
  assert.equal(compareRate('container', source, reading), 'match')
  assert.equal(
    compareRate('container', source, { ...reading, value: reading.value + 1n }),
    'different',
  )
  assert.equal(
    compareRate('container', source, { ...reading, end_day: reading.end_day + 1 }),
    'period',
  )
  for (const invalid of [
    ltl.excerpt,
    text + ' ' + text,
    '62.3%',
    container.excerpt.replace('705', '706'),
    container.excerpt.replace(/\d+\/\d+\/\d+/, '02/31/2026'),
  ])
    assert.throws(() => carrierRate('container', invalid))
})

test('an old or changed oracle never supplies a false match', () => {
  const verify = (other: typeof feed) =>
    checkRule('container', chain, other, chain.ruleHash, reading)
  assert.equal(verify(feed), reading)
  assert.throws(() => verify({ ...feed, paused: true }))
  assert.throws(() => verify({ ...feed, version: 2 }))
  assert.throws(() => verify({ ...feed, rule: { ...feed.rule, source: sources.diesel.url } }))
  assert.throws(() => verify({ ...feed, rule: { ...feed.rule, category: 'ltl' } }))
  assert.throws(() => checkRule('container', chain, feed, 'different', reading))
  assert.throws(() => checkRule('container', chain, feed, chain.ruleHash, undefined))
  assert.throws(() =>
    checkRule('container', chain, feed, chain.ruleHash, { ...reading, feed_id: 33n }),
  )
  const historical = { ...reading, seq: 1n }
  assert.throws(() => checkRule('container', chain, feed, chain.ruleHash, historical))
  assert.equal(
    checkRule('container', chain, feed, chain.ruleHash, historical, source.end),
    historical,
  )
  assert.throws(() => checkRule('container', chain, feed, chain.ruleHash, historical, '2025-01-01'))
})

test('browser verification contacts the preset directly without cookies or redirects', async () => {
  assert.equal(supportsCheck('web'), false)
  const result = await directReading('xlm', async (url, options) => {
    assert.equal(url, sources.xlm.url)
    assert.equal(options?.credentials, 'omit')
    assert.equal(options?.redirect, 'error')
    assert.equal(options?.cache, 'no-store')
    return Response.json({ data: { base: 'XLM', currency: 'USD', amount: '0.12' } })
  })
  assert.equal(result.value, 0.12)
  await assert.rejects(
    directReading('xlm', async () =>
      Response.json({ data: { base: 'BTC', currency: 'USD', amount: '1' } }),
    ),
  )
  await assert.rejects(
    directReading('temp', async () =>
      Response.json({ current: { temperature_2m: 15 }, current_units: { temperature_2m: '°F' } }),
    ),
  )
  await assert.rejects(directReading('container', async () => new Response(null, { status: 403 })))
})
