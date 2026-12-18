import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { limiter, parseWanted } from '../server/create'
import { encodeSource } from '../src/recipe'

const source = encodeSource({
  url: 'https://www.example.org/rates',
  locator: { kind: 'json', path: ['rates', 'EUR'] },
  decimal: '.',
  divide: 1,
})

test('a request to create names sources and settings from the allowed ones only', () => {
  const wanted = parseWanted({
    items: [{ source, unit: 'EUR' }, { key: 'container' }],
    minutes: 60,
    group: ' Rates ',
  })
  assert.equal(wanted.minutes, 60)
  assert.equal(wanted.change, 0.25)
  assert.equal(wanted.group, 'Rates')
  assert.deepEqual(wanted.origins[1], { key: 'container' })
  assert.equal(wanted.origins[0].key, 'web')
  assert.equal(wanted.origins[0].web?.unit, 'EUR')
  assert.equal(wanted.origins[0].web?.url, 'https://www.example.org/rates')
  // One number is never a group.
  assert.equal(parseWanted({ items: [{ source }], minutes: 5, group: 'x' }).group, undefined)
  assert.equal(parseWanted({ items: [{ source }], minutes: 5, change: null }).change, null)
  for (const bad of [
    {},
    { items: [], minutes: 60 },
    { items: Array(9).fill({ source }), minutes: 60 },
    { items: [{ source }], minutes: 7 },
    { items: [{ source }], minutes: 60, change: 0.9 },
    { items: [{ source: 'https://www.example.org/rates' }], minutes: 60 },
    { items: [{ source: source.replace('https://', 'http://') }], minutes: 60 },
    { items: [{ key: 'nothing' }], minutes: 60 },
    { items: [{ source, unit: 'x'.repeat(11) }], minutes: 60 },
    { items: [{ source }, { source }], minutes: 60, group: 'x'.repeat(33) },
  ])
    assert.throws(() => parseWanted(bad), JSON.stringify(bad).slice(0, 80))
})

test('creations are limited for one connection and for the whole service', () => {
  const limit = limiter(3, 5)
  const start = 1_000_000
  assert.equal(limit.allow('a', 2, start), true)
  // A request counts for every number it asks for.
  assert.equal(limit.allow('a', 2, start), false)
  assert.equal(limit.allow('a', 1, start), true)
  assert.equal(limit.allow('a', 1, start), false)
  // Another connection has its own share, until the service reaches its own.
  assert.equal(limit.allow('b', 2, start), true)
  assert.equal(limit.allow('c', 1, start), false)
  // An hour later the connection may create again, and a day later so may everyone.
  assert.equal(limit.allow('a', 1, start + 3600_000), false, 'the day is still full')
  assert.equal(limit.allow('a', 3, start + 24 * 3600_000), true)
})
