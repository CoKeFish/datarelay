import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  decodeSource,
  encodeSource,
  exampleUrl,
  locatorKey,
  publicUrl,
  type Locator,
} from '../src/recipe'

const page = 'https://example.org/prices'
const locators: Locator[] = [
  { kind: 'json', path: ['rates', 'a.b', '0'] },
  { kind: 'json', path: [] },
  { kind: 'table', table: 'Fuel & prices (USD)', tableNth: 1, row: 'U.S.', rowNth: 0, column: 3 },
  { kind: 'text', before: 'will be as follows:', after: '% (' },
]
test('only public HTTPS addresses without credentials are accepted', () => {
  assert.equal(publicUrl(exampleUrl), exampleUrl)
  for (const address of [
    'http://weather.example.org',
    'https://localhost/',
    'https://[::1]/',
    'https://127.0.0.1',
    'https://0x7f.1/',
    'https://a:b@weather.example.org',
    'https://host.internal',
    'https://example.com:8443/',
    'https://example.com/page#part',
    'https://example.com?api_key=secret',
    'https://example.com?access_token=secret',
    'not an address',
  ])
    assert.throws(() => publicUrl(address), address)
})
test('a source keeps the address and the locator, and gives both back', () => {
  for (const locator of locators) {
    const source = encodeSource(page, locator)
    assert.ok(source.startsWith(page + '#kind=' + locator.kind))
    assert.deepEqual(decodeSource(source), { url: page, locator })
  }
})
test('equal locators give equal text whatever the order of their members', () => {
  const shuffled = { after: '% (', before: 'will be as follows:', kind: 'text' } as Locator
  assert.equal(locatorKey(shuffled), locatorKey(locators[3]))
})
test('a source that was not written by encodeSource is refused', () => {
  const source = encodeSource(page, locators[2])
  for (const altered of [
    page,
    source + '&extra=1',
    source.replace('column=3', 'column=3.0'),
    source.replace('column=3', 'column=x'),
    source.replace('kind=table', 'kind=other'),
    source.replace('https://example.org', 'https://localhost'),
    source.replace('https:', 'http:'),
  ])
    assert.equal(decodeSource(altered), null, altered)
  assert.throws(() => encodeSource(page, { kind: 'text', before: 'x'.repeat(1100), after: '' }))
})
