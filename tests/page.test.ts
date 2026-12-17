import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { findNumbers, pick } from '../server/page'
import { failureOf } from '../server/read'
import { isPublicAddress } from '../server/public-fetch'
import type { Candidate, Locator } from '../src/recipe'

const html = 'text/html'
const find = (raw: string, type = html) => findNumbers(raw, type).candidates
const by = (list: Candidate[], value: number) => list.find((c) => c.value === value)!
const fuel = (diesel: string, week = '12/14/26') => `<title> Fuel update </title>
  <table><caption>Diesel prices</caption>
    <thead><tr><th>Region</th><th>12/07/26</th><th>${week}</th></tr></thead>
    <tbody><tr><td>U.S.</td><td>5.286</td><td>${diesel}</td></tr>
           <tr><td>East Coast</td><td>5.327</td><td>5.155</td></tr></tbody></table>
  <table><caption>Gasoline prices</caption>
    <tr><td>U.S.</td><td>3.464</td><td>$3.393</td></tr></table>`

test('a table cell is found by caption, row and column, and read again after it changes', () => {
  const found = find(fuel('5.015'))
  assert.equal(findNumbers(fuel('5.015'), html).title, 'Fuel update')
  assert.equal(found.length, 6)
  const { locator, label, evidence } = by(found, 5.015)
  assert.deepEqual(locator, {
    kind: 'table',
    table: 'Diesel prices',
    tableNth: 0,
    row: 'U.S.',
    rowNth: 0,
    column: 2,
  })
  assert.equal(label, 'U.S. · 12/14/26 · Diesel prices')
  assert.equal(evidence, label + ' = 5.015')
  assert.equal(by(found, 3.393).unit, 'USD')
  assert.equal(pick(fuel('4.987', '12/21/26'), html, locator).value, 4.987)
})
test('a page that lost the row, the table or the number withholds the reading', () => {
  const { locator } = by(find(fuel('5.015')), 5.015)
  for (const changed of [
    fuel('5.015').replace('<td>U.S.</td><td>5.286</td>', '<td>USA</td><td>5.286</td>'),
    fuel('5.015').replace('Diesel prices', 'Diesel'),
    fuel('n/a'),
    '<p>Service unavailable</p>',
  ]) {
    try {
      pick(changed, html, locator)
      assert.fail('The reading should be withheld')
    } catch (error) {
      assert.equal(failureOf(error), 'changed')
    }
  }
})
test('rows without a label and repeated tables stay distinct', () => {
  const grid = '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>'
  const found = find(grid + grid)
  assert.equal(found.length, 8)
  assert.equal(new Set(found.map((c) => JSON.stringify(c.locator))).size, 8)
  assert.equal(pick(grid + grid, html, by(found, 4).locator).value, 4)
})
const notice = (rate: string, from = '12/16/2026') =>
  `<body><nav>Call 1-800-235-5569</nav><p>QUOTE FROM WED 12/23/2026 TO TUE 12/29/2026
   LTL SHIPMENTS: 40.82% (27.07% average one year ago today)</p><p>CONTAINER SHIPMENTS:
   Effective Wed ${from} to Tue 12/22/2026 the container fuel will be as follows:
   ${rate}% (39.9% average one year ago today) <script>var x = 99.5</script></p></body>`

test('a number in text is found by the words around it, whatever the dates near it', () => {
  const found = find(notice('62.3'))
  const { locator, unit, evidence } = by(found, 62.3)
  assert.deepEqual(locator, {
    kind: 'text',
    before: 'the container fuel will be as follows:',
    after: '% (',
  })
  assert.equal(unit, '%')
  assert.equal(evidence, 'the container fuel will be as follows: 62.3% (')
  assert.equal(by(found, 40.82).locator.kind, 'text')
  assert.equal(pick(notice('58.1', '12/23/2026'), html, locator).value, 58.1)
  assert.throws(() => pick(notice('62.3').replace('as follows', 'as shown'), html, locator))
})
test('text keeps the order of the page through nested and adjacent elements', () => {
  const page = `<p><b>LTL SHIPMENTS: </b></p><p><u>40.82%</u> (27.07% average)</p>
    <div><span>Stock</span><span>12</span><span>units</span><span>34</span><span>boxes</span></div>
    <table><thead><tr><th colspan="2">Currency</th><th>Spot</th></tr></thead>
      <tr><td>USD</td><td>US dollar</td><td>1.0711</td></tr></table>`
  const found = find(page)
  assert.deepEqual(by(found, 40.82).locator, {
    kind: 'text',
    before: 'LTL SHIPMENTS:',
    after: '% (',
  })
  assert.deepEqual(
    found.map((c) => c.value),
    [1.0711, 40.82, 12, 34],
  )
  assert.equal(by(found, 1.0711).label, 'USD · Spot')
})
test('dates, phone numbers, scripts and numbers that cannot be told apart are left out', () => {
  const values = find(notice('62.3')).map((c) => c.value)
  assert.deepEqual(values, [40.82, 62.3])
})
test('written numbers accept symbols and thousands, and nothing ambiguous', () => {
  const cell = (text: string) => find(`<table><tr><td>Total</td><td>${text}</td></tr></table>`)
  const read = (text: string) => cell(text)[0]?.value
  assert.equal(read('$1,234.50'), 1234.5)
  assert.equal(read('−2.4'), -2.4)
  assert.equal(read('62.3 %'), 62.3)
  assert.equal(cell('€ 7')[0].unit, 'EUR')
  for (const text of ['1,23', '12/16/2026', '1.2.3', '5 kg', '0.1234567', '99999999999', ''])
    assert.equal(read(text), undefined, text)
})
test('JSON numbers are found by path, including decimal strings and awkward keys', () => {
  const body = { 'a.b': 0, a: { b: -2.01 }, rows: [{ n: '3.14' }], ok: true, tiny: 1e-7 }
  const found = find(JSON.stringify(body), 'application/json')
  assert.deepEqual(
    found.map((c) => [c.label, c.value]),
    [
      ['$["a.b"]', 0],
      ['$.a.b', -2.01],
      ['$.rows["0"].n', 3.14],
    ],
  )
  const locator: Locator = { kind: 'json', path: ['rows', '0', 'n'] }
  assert.equal(pick('{"rows":[{"n":2.5}]}', 'text/plain', locator).value, 2.5)
  assert.throws(() => pick('{"rows":[]}', 'application/json', locator), /withheld/)
})
test('the server never connects to a private address', () => {
  for (const address of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1'])
    assert.equal(isPublicAddress(address), false, address)
  for (const address of ['100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255'])
    assert.equal(isPublicAddress(address), false, address)
  for (const address of ['8.8.8.8', '104.16.0.1', '172.32.0.1'])
    assert.equal(isPublicAddress(address), true, address)
})
