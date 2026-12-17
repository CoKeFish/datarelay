import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { makeTemplate, parseTemplate, precision } from '../src/template'
import { keys } from '../src/sources'
const file = (name: string) =>
  JSON.parse(readFileSync('contracts/templates/' + name + '.json', 'utf8'))
test('templates work for reviewed presets and keep the consumer optional', () => {
  assert.deepEqual(
    parseTemplate(file('bridge')),
    makeTemplate('bridge', ['container', 'ltl', 'diesel']),
  )
  assert.equal(parseTemplate(file('weather')).freight, false)
  for (const key of keys) {
    const template = makeTemplate('oracle-' + key, [key])
    assert.deepEqual(parseTemplate(template), template)
  }
  assert.equal(precision('xlm'), 6)
})
test('reject unsafe paths, alternate networks, empty projects, unknown fields and unsupported input', () => {
  for (const patch of [
    { project: '../test' },
    { project: '🌐' },
    { network: 'mainnet' },
    { schema: 2 },
    { url: 'https://example.com' },
    { feeds: [] },
    { feeds: Array(9).fill(file('bridge').feeds[0]) },
  ]) {
    assert.throws(() => parseTemplate({ ...file('bridge'), ...patch }), /Invalid template/)
  }
  assert.throws(() => parseTemplate({ ...file('weather'), freight: true }))
})
test('reject duplicate names and invalid feed bounds before calling Stellar', () => {
  const bridge = file('bridge')
  const original = bridge.feeds[0]
  for (const patch of [
    { source: 'unknown' },
    { name: 'ltl' },
    { min: -1 },
    { max: 10001 },
    { min: 100, max: 10 },
    { maxDelta: -1 },
    { maxAgeSeconds: 59 },
    { maxDelta: 0.1 },
    { min: 1e80 },
    { publisher: 'another account' },
  ]) {
    const changed = file('bridge')
    changed.feeds[0] = { ...original, ...patch }
    assert.throws(() => parseTemplate(changed), /Invalid template/)
  }
})
