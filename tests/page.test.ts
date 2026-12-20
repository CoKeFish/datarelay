import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { findNumbers, pick } from '../server/page'
import { failureOf } from '../server/read'
import { isPublicAddress } from '../server/public-fetch'
import type { Candidate, Locator } from '../src/recipe'

const html = 'text/html'
const find = (raw: string, type = html) => findNumbers(raw, type).candidates
const by = (list: Candidate[], value: number) => list.find((c) => c.value === value)!
const follow = (raw: string, type: string, locator: Locator, divide = 1) =>
  pick(raw, type, { locator, decimal: '.', divide })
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
  assert.deepEqual(by(found, 5.015).spot, { before: '5.286', text: '5.015' })
  assert.equal(by(found, 3.393).unit, 'USD')
  assert.equal(follow(fuel('4.987', '12/21/26'), html, locator).value, 4.987)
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
      follow(changed, html, locator)
      assert.fail('The reading should be withheld')
    } catch (error) {
      assert.equal(failureOf(error), 'changed')
    }
  }
})
test('a row of a ranking is known by its name, and an older rule still reads it by place', () => {
  const ranking = (...rows: [string, string][]) =>
    '<table><thead><tr><th>#</th><th>Country</th><th>Population</th></tr></thead>' +
    rows.map(([a, b], i) => `<tr><td>${i + 1}</td><td>${a}</td><td>${b}</td></tr>`).join('') +
    '</table>'
  const before = ranking(['India', '1,463,865,525'], ['China', '1,416,096,094'])
  const after = ranking(['China', '1,416,000,000'], ['India', '1,470,000,000'])
  const india = by(find(before), 1463865525)
  assert.equal(india.label, 'India · Population')
  // It follows the country when it changes places.
  assert.equal(follow(after, html, india.locator).value, 1470000000)
  // Rules published before that name no row. They keep reading the first one.
  const first: Locator = { ...(india.locator as Locator & { kind: 'table' }), row: '', rowNth: 0 }
  assert.equal(follow(before, html, first).value, 1463865525)
  assert.equal(follow(after, html, first).value, 1416000000)
})
test('a row with no name says which year it is today, and a bullet takes its heading', () => {
  const years =
    '<table><thead><tr><th>Year</th><th>Population</th></tr></thead>' +
    '<tr><td>2026</td><td>8,300,678,396</td></tr></table>'
  assert.equal(by(find(years), 8300678396).label, 'Row 1 (2026) · Population')
  const city =
    '<table><tr><th colspan="2">Population (2017)[1]</th></tr>' +
    '<tr><th>• Capital city</th><td>6,269,384</td></tr></table>'
  const found = by(find(city), 6269384)
  assert.equal(found.label, 'Population (2017), Capital city')
  assert.equal(follow(city, html, found.locator).value, 6269384)
})
test('a figure takes the name and the unit that its record gives', () => {
  const api = (body: unknown, host = '') =>
    findNumbers(JSON.stringify(body), 'application/json', undefined, host).candidates
  const uf = { nombre: 'Unidad de fomento (UF)', unidad_medida: 'Pesos', valor: 41590.13 }
  const [found] = api({ uf }, 'mindicador.cl')
  assert.deepEqual([found.name, found.unit], ['Unidad de fomento (UF)', 'CLP'])
  // Without a country, "Pesos" stays as the source writes it.
  assert.equal(api({ uf })[0].unit, 'Pesos')
  assert.equal(api({ ipc: { unidad_medida: 'Porcentaje', valor: -0.2 } })[0].unit, '%')
  assert.equal(api({ data: { amount: '0.117', base: 'XLM', currency: 'USD' } })[0].unit, 'USD')
  // Here the euro is what has a price, not its unit. And a quantity is not a unit.
  assert.equal(api({ currency: 'EUR', rate: 1.07 })[0].unit, '')
  assert.equal(api({ Unit: '1', unit: '100', value: 5.5 })[2].unit, '')
  const rates = api({ base: 'USD', rates: { EUR: 0.93 } })
  assert.equal(rates[0].unit, 'EUR')
})
test('a number on display is named by its own box, not by the next one', () => {
  const row = (name: string, value: string) =>
    `<div class="row"><div><label>${name}</label></div><div><b>${value}</b></div><a>See</a></div>`
  const bank = find(
    row('Unit of account (UF)', '41590.13') + row('Average value (IVP)', '43005.41'),
  )
  assert.equal(by(bank, 41590.13).name, 'Unit of account (UF)')
  assert.equal(by(bank, 43005.41).name, 'Average value (IVP)')
  // "Compra" says too little without the heading of its group.
  const side = (name: string, value: string) => `<div><i>${name}</i><div>$${value}</div></div>`
  const group = (name: string, a: string, b: string) =>
    `<section><h3>${name}</h3>${side('Compra', a)}${side('Venta', b)}</section>`
  const house = find(
    group('Dólar blue', '1670.5', '1690.5') + group('Dólar MEP', '1655.5', '1661.5'),
  )
  assert.deepEqual(
    house.map((c) => c.name),
    ['Dólar blue, Compra', 'Dólar blue, Venta', 'Dólar MEP, Compra', 'Dólar MEP, Venta'],
  )
})
test('rows without a label and repeated tables stay distinct', () => {
  const grid = '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>'
  const found = find(grid + grid)
  assert.equal(found.length, 8)
  assert.equal(new Set(found.map((c) => JSON.stringify(c.locator))).size, 8)
  assert.equal(follow(grid + grid, html, by(found, 4).locator).value, 4)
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
  assert.deepEqual(by(found, 62.3).spot, { before: 'will be as follows:', text: '62.3' })
  assert.equal(by(found, 40.82).locator.kind, 'text')
  assert.equal(follow(notice('58.1', '12/23/2026'), html, locator).value, 58.1)
  assert.throws(() => follow(notice('62.3').replace('as follows', 'as shown'), html, locator))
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
  // Only a cell that is a number alone is read by its row and column.
  const read = (text: string) => cell(text).find((c) => c.locator.kind === 'table')?.value
  assert.equal(read('$1,234.50'), 1234.5)
  assert.equal(read('−2.4'), -2.4)
  assert.equal(read('62.3 %'), 62.3)
  assert.equal(cell('€ 7')[0].unit, 'EUR')
  assert.equal(read('1,234'), 1234)
  assert.equal(read('1,234.5'), 1234.5)
  assert.equal(read('1234.567'), 1234.567)
  for (const text of ['12/16/2026', '1.2.3', '1,23,4', '5 kg', '0.1234567', '99999999999', ''])
    assert.equal(read(text), undefined, text)
  // A number beside other words in a cell is still found, as text, by the words around it.
  const [weight] = cell('5 kg')
  assert.deepEqual([weight.locator.kind, weight.value], ['text', 5])
  assert.equal(weight.locator.kind === 'text' && weight.locator.after, 'kg')
})
test('a page laid out in tables gives the numbers written beside words in its cells', () => {
  const row = (rank: string, title: string, points: string) =>
    `<tr><td>${rank}</td><td>${title}</td></tr><tr><td></td><td>${points} points by someone | 40 comments</td></tr>`
  const board = find(
    '<table id="main"><tr><td><table>' +
      row('1.', 'A tool for oracles', '165') +
      row('2.', 'Another story', '1291') +
      '</table></td></tr></table>',
  )
  const points = board.filter(
    (c) => c.locator.kind === 'text' && c.locator.after.startsWith('points'),
  )
  assert.deepEqual(
    points.map((c) => c.value),
    [165, 1291],
  )
})
test('a page in Spanish writes thousands with a point, and its numbers are read that way', () => {
  const page = (text: string) =>
    `<html lang="es-CO"><body><p>Precio del producto: $ ${text} con envío gratis</p></body></html>`
  const read = (text: string) => findNumbers(page(text), html).candidates[0]?.value
  assert.equal(findNumbers(page('1'), html).decimal, ',')
  assert.equal(read('89.900'), 89900)
  assert.equal(read('2.899.900'), 2899900)
  assert.equal(read('1.234,56'), 1234.56)
  assert.equal(read('5,015'), 5.015)
  assert.equal(read('4.8'), 4.8)
  assert.equal(read('0.900'), 0.9)
  assert.equal(findNumbers(page('89.900'), html).candidates[0].unit, '')
  // The recipe keeps the mark, so a later reading does not depend on the page saying it.
  const { locator } = findNumbers(page('89.900'), html).candidates[0]
  const english = page('91.500').replace('es-CO', 'en')
  assert.equal(pick(english, html, { locator, decimal: ',', divide: 1 }).value, 91500)
  assert.equal(pick(english, html, { locator, decimal: '.', divide: 1 }).value, 91.5)
})
test('a recipe can turn cents into units, and refuses what it cannot store', () => {
  const body = '{"price":{"final":5970000,"rate":1.0711}}'
  const final: Locator = { kind: 'json', path: ['price', 'final'] }
  assert.equal(follow(body, 'application/json', final, 100).value, 59700)
  const rate: Locator = { kind: 'json', path: ['price', 'rate'] }
  assert.throws(() => follow(body, 'application/json', rate, 1_000_000), /six decimal/)
  assert.ok(findNumbers(body, 'application/json').context.includes('5970000'))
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
  assert.equal(follow('{"rows":[{"n":2.5}]}', 'text/plain', locator).value, 2.5)
  assert.throws(() => follow('{"rows":[]}', 'application/json', locator), /withheld/)
})
test('the server never connects to a private address', () => {
  for (const address of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1'])
    assert.equal(isPublicAddress(address), false, address)
  for (const address of ['100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255'])
    assert.equal(isPublicAddress(address), false, address)
  for (const address of ['8.8.8.8', '104.16.0.1', '172.32.0.1'])
    assert.equal(isPublicAddress(address), true, address)
})
test('a row of a list is found by its name, wherever the list puts it', () => {
  const list = (rows: object[]) => JSON.stringify({ data: rows })
  const btc = { symbol: 'BTC', rank: 1, price: 97000.5 }
  const xlm = { symbol: 'XLM', rank: 14, price: 0.1147 }
  const found = find(list([btc, xlm]), 'application/json')
  assert.deepEqual(
    found.map((c) => c.label),
    [
      '$.data[symbol=BTC].rank',
      '$.data[symbol=BTC].price',
      '$.data[symbol=XLM].rank',
      '$.data[symbol=XLM].price',
    ],
  )
  const { locator } = by(found, 0.1147)
  const moved = list([{ symbol: 'ETH', rank: 2, price: 3100 }, { ...xlm, price: 0.12 }, btc])
  assert.equal(follow(moved, 'application/json', locator).value, 0.12)
  assert.throws(() => follow(list([btc]), 'application/json', locator), /withheld/)
  assert.throws(() => follow(list([xlm, xlm, btc]), 'application/json', locator), /withheld/)
  // A recipe written by position still reads the position.
  const second: Locator = { kind: 'json', path: ['data', '1', 'price'] }
  assert.equal(follow(moved, 'application/json', second).value, 0.12)
})
test('numbers and dates never name a row, because they change', () => {
  const days = [
    { date: '2026-12-16', rank: 1, close: '5.01' },
    { date: '2026-12-17', rank: 2, close: '5.02' },
  ]
  const labels = find(JSON.stringify(days), 'application/json').map((c) => c.label)
  assert.deepEqual(labels.slice(0, 2), ['$["0"].rank', '$["0"].close'])
  const ids = [
    { id: 7, v: 1 },
    { id: 9, v: 2 },
  ]
  assert.equal(find(JSON.stringify(ids), 'application/json')[1].label, '$[id=7].v')
})

test('a central bank does not write its own money, so the country of the site gives it', () => {
  const feed = (code: string) =>
    `<Currency Kod="${code}"><Unit>1</Unit><ForexBuying>51.2318</ForexBuying>` +
    `<ForexSelling>51.3241</ForexSelling><CrossRateUSD>1.5457</CrossRateUSD></Currency>`
  const xml = `<?xml version="1.0"?><Tarih_Date>${feed('USD')}${feed('EUR')}</Tarih_Date>`
  const unitsAt = (host: string) =>
    findNumbers(xml, 'text/xml', undefined, host)
      .candidates.filter(({ label }) => label.includes('Kod=EUR'))
      .map(({ label, unit }) => [label.split('.').at(-1), unit])
  assert.deepEqual(unitsAt('www.tcmb.gov.tr'), [
    ['Unit', ''],
    ['ForexBuying', 'TRY'],
    ['ForexSelling', 'TRY'],
    // A rate between two other currencies is not in lira.
    ['CrossRateUSD', ''],
  ])
  // A site that belongs to no country says nothing, and the page asks for the unit.
  assert.deepEqual(
    unitsAt('rates.example.com').map(([, unit]) => unit),
    ['', '', '', ''],
  )
  // The European Central Bank counts how much of each currency one euro buys.
  const table =
    '<table><thead><tr><th>Currency</th><th>Spot</th></tr></thead>' +
    '<tr><td>JPY</td><td>172.87</td></tr><tr><td>USD</td><td>1.0704</td></tr></table>'
  const ecb = findNumbers(table, 'text/html', undefined, 'www.ecb.europa.eu').candidates
  assert.deepEqual(
    ecb.map(({ unit }) => unit),
    ['JPY', 'USD'],
  )
})

test('a dollar sign is the money of the country of the site, unless the page says which', () => {
  const unitOn = (host: string, price: string, lang = 'es') =>
    findNumbers(
      `<html lang="${lang}"><body><p>Precio del telefono ${price} con envio</p></body></html>`,
      'text/html',
      undefined,
      host,
    ).candidates[0].unit
  assert.equal(unitOn('www.tienda.com.co', '$ 89.900'), 'COP')
  assert.equal(unitOn('www.tienda.com.co', '$89.900'), 'COP')
  assert.equal(unitOn('www.tienda.com.mx', '$1,299.00', 'es-MX'), 'MXN')
  assert.equal(unitOn('www.tienda.com.co', 'US$ 12'), 'USD')
  assert.equal(unitOn('www.loja.com.br', 'R$ 89,90', 'pt-BR'), 'BRL')
  // Anyone can hold a name that ends in ".co".
  assert.equal(unitOn('shop.co', '$12.50', 'en'), 'USD')
  assert.equal(unitOn('www.example.com', '$ 89.900'), '')
})

test('a heading gives its unit to the cells under it', () => {
  const table =
    '<table><thead><tr><th>Name</th><th>Price (EUR)</th><th>Change %</th><th>Sales (USD million)</th>' +
    '</tr></thead><tr><td>Copper</td><td>9.50</td><td>1.2</td><td>40</td></tr></table>'
  assert.deepEqual(
    findNumbers(table, 'text/html').candidates.map(({ unit }) => unit),
    ['EUR', '%', ''],
  )
})

test('a value after a date keeps the name before it, and the date is not offered', () => {
  const page = (day: string, uf: string, lang = 'es') =>
    `<html lang="${lang}"><body><h1>Banco Central</h1><div><p>Valor UF (${day})</p><p>$${uf}</p></div>` +
    `<div><p>Valor UTM (${day})</p><p>$72.802</p></div></body></html>`
  const first = findNumbers(page('20 de diciembre de 2026', '41.590,13'), 'text/html')
  assert.deepEqual(
    first.candidates.map(({ value, name }) => [value, name]),
    [
      [41590.13, 'Valor UF'],
      [72802, 'Valor UTM'],
    ],
  )
  // The words around it are the ones on the page, for the owner to compare.
  assert.match(first.candidates[0].evidence, /Valor UF \(20 de diciembre de 2026\) \$41\.590,13/)
  // Another day and another month, and the same rule reads the new value.
  const { locator } = first.candidates[0]
  const recipe = { locator, decimal: first.decimal, divide: 1 }
  for (const day of ['3 de enero de 2027', '03-01-2027', '3 de enero', '03/01/2027 14:35 hrs'])
    assert.equal(pick(page(day, '41.777,01'), 'text/html', recipe).value, 41777.01, day)
  const only = (html: string, lang: string) =>
    findNumbers(`<html lang="${lang}"><body>${html}</body></html>`, 'text/html').candidates.map(
      ({ value }) => value,
    )
  assert.deepEqual(only('<p>Gold price, December 20, 2026</p><b>$4,310.50</b>', 'en'), [4310.5])
  assert.deepEqual(only('<p>Dolar kuru 20 Aralık 2026</p><b>51,2318</b>', 'tr'), [51.2318])
  assert.deepEqual(only('<p>Курс доллара на 20 декабря 2026 г.</p><b>83,4458</b>', 'ru'), [83.4458])
  assert.deepEqual(only('<p>米ドル相場 2026年12月20日</p><b>161.22</b>', 'ja'), [161.22])
  assert.deepEqual(only('<p>Inflación 2026: 3,4%</p>', 'es'), [3.4])
  // The page of the Central Bank of Chile writes the date first, and a short name after it.
  const chile = findNumbers(
    '<html lang="es"><body><p>Anterior Siguiente</p><p>20 de diciembre de 2026</p><p>UF</p><p>$41.590,13</p>' +
      '<p>UTM (DIC)</p><p>$72.802,0</p></body></html>',
    'text/html',
  ).candidates
  assert.deepEqual(
    chile.map(({ value, label }) => [value, label.split(' …')[0]]),
    [
      [41590.13, 'UF'],
      [72802, 'UTM (DIC)'],
    ],
  )
  // A count is not a date, and a page can declare a language that does not exist.
  assert.deepEqual(
    only('<p>Gold medals 12 of them</p><p>Silver medals 25</p>', 'not a tag'),
    [12, 25],
  )
})

test('a rule published before that names a part of a date still reads it', () => {
  const html =
    '<html lang="es"><body><p>Cierre del 20 de diciembre: 41.590,13 pesos</p></body></html>'
  const recipe = (before: string, after: string) =>
    ({ locator: { kind: 'text', before, after }, decimal: ',', divide: 1 }) as const
  assert.equal(pick(html, 'text/html', recipe('de diciembre:', 'pesos')).value, 41590.13)
  assert.equal(pick(html, 'text/html', recipe('Cierre del', 'de diciembre:')).value, 20)
})
