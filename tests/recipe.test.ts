import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  decodeSource,
  divided,
  encodeSource,
  exampleUrl,
  locatorKey,
  publicUrl,
  spotUrl,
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
    const recipe = { url: page, locator, decimal: ',', divide: 100 } as const
    const source = encodeSource(recipe)
    assert.ok(source.startsWith(page + '#kind=' + locator.kind))
    assert.ok(source.endsWith('&decimal=%2C&divide=100'))
    assert.deepEqual(decodeSource(source), recipe)
  }
})
test('equal locators give equal text whatever the order of their members', () => {
  const shuffled = { after: '% (', before: 'will be as follows:', kind: 'text' } as Locator
  assert.equal(locatorKey(shuffled), locatorKey(locators[3]))
})
test('a source that was not written by encodeSource is refused', () => {
  const plain = { decimal: '.', divide: 1 } as const
  const source = encodeSource({ url: page, locator: locators[2], ...plain })
  for (const altered of [
    page,
    source + '&extra=1',
    source.replace('divide=1', 'divide=7'),
    source.replace('decimal=.', 'decimal=%3B'),
    source.replace('&decimal=.&divide=1', ''),
    source.replace('column=3', 'column=3.0'),
    source.replace('column=3', 'column=x'),
    source.replace('kind=table', 'kind=other'),
    source.replace('https://example.org', 'https://localhost'),
    source.replace('https:', 'http:'),
  ])
    assert.equal(decodeSource(altered), null, altered)
  const long: Locator = { kind: 'text', before: 'x'.repeat(1100), after: '' }
  assert.throws(() => encodeSource({ url: page, locator: long, ...plain }))
})
test('a value is divided exactly or not at all', () => {
  assert.equal(divided(5970000, 100), 59700)
  assert.equal(divided(62.3, 100), 0.623)
  assert.equal(divided(1.0711, 1), 1.0711)
  assert.equal(divided(1.0711, 1_000_000), undefined)
})
test('a link to the page highlights the number after the words before it', () => {
  const link = spotUrl(page, { before: 'as follows:', text: '62.3' })
  assert.equal(link, page + '#:~:text=as%20follows%3A-,62.3')
  assert.equal(spotUrl(page, { before: '', text: '-2,4' }), page + '#:~:text=%2D2%2C4')
})
test('a recipe says when a browser must open the page, and old sources stay as they were', () => {
  const recipe = { url: page, locator: locators[2], decimal: '.', divide: 1 } as const
  const plain = encodeSource(recipe)
  const browsed = encodeSource({ ...recipe, via: 'browser' })
  assert.equal(browsed, plain + '&via=browser')
  assert.deepEqual(decodeSource(browsed), { ...recipe, via: 'browser' })
  assert.deepEqual(decodeSource(plain), recipe)
  assert.equal(decodeSource(plain + '&via=phone'), null)
})
