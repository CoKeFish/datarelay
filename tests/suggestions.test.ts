import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { findNumbers, pick } from '../server/page'
import { guidanceFor } from '../src/suggestions'
import { encodeSource, decodeSource, type Inspection } from '../src/recipe'

const html = 'text/html'
const inspect = (source: string, type = html): Inspection => {
  const result = findNumbers(source, type)
  return { ...result, total: result.candidates.length }
}
const page = (body: string, currency = 'COP') =>
  '<html lang="en"><head><meta itemprop="priceCurrency" content="' +
  currency +
  '"></head><body>' +
  body +
  '</body></html>'
const offer = (id: string, name: string, cents: string, amount: string) =>
  [
    '<section class="game_area_purchase_game"><h2>Buy ' + name + '</h2>',
    '<input name="subid" value="' + id + '"><div class="game_purchase_action">',
    '<div data-price-final="' + cents + '" data-discount="25">',
    '<span class="discount_original_price">COL$ 121.800</span>',
    '<span class="discount_final_price">COL$ ' + amount + '</span>',
    '</div></div></section>',
  ].join('')
const base = offer('81', 'Example', '9135000', '91.350')
const gold = offer('82', 'Example Gold Edition', '18900000', '189.000')
test('store suggestions point to the base package and match requests for another edition', () => {
  const result = inspect(page('<p>Reviews: 512</p>' + base + gold))
  const { fields, suggestions } = guidanceFor(result, 'es')
  assert.deepEqual(
    suggestions.map((i) => [fields[i].name, result.candidates[i].value, result.candidates[i].unit]),
    [
      ['Precio actual', 91350, 'COP'],
      ['Precio original', 121800, 'COP'],
      ['Descuento', 25, '%'],
      // The other edition follows the base package.
      ['Precio actual', 189000, 'COP'],
      ['Descuento', 25, '%'],
    ],
  )
  for (const [language, phrase] of [
    ['es', 'precio final de la edición Gold'],
    ['en', 'current price Gold'],
    ['pt', 'preço da edição Gold'],
  ]) {
    const answer = guidanceFor(result, language, phrase)
    assert.equal(answer.fields[answer.suggestions[0]].detail, 'Example Gold Edition')
    assert.equal(result.candidates[answer.suggestions[0]].value, 189000)
  }
})
test('a published price follows the same package and currency after a sale or a reorder', () => {
  const result = inspect(page(base + gold))
  const locator = result.candidates[0].locator
  const url = 'https://example.org/store'
  const recipe = decodeSource(encodeSource({ locator, url, decimal: '.', divide: 1 }))
  assert.ok(recipe)
  const newPrice = offer('81', 'Example', '9900000', '99.000')
  assert.equal(pick(page(gold + newPrice), html, recipe).value, 99000)
  const full =
    '<section class="game_area_purchase_game"><h2>Example</h2><input name="subid" value="81"><div class="game_purchase_action"><div data-price-final="12180000">COL$ 121.800</div></div></section>'
  assert.equal(pick(page(full), html, recipe).value, 121800)
  for (const changed of [
    page(gold),
    page(base + base),
    page(base, 'USD'),
    page(base.replace('9135000', '500')),
  ]) {
    assert.throws(() => pick(changed, html, recipe))
  }
})
test('noise is demoted and currency codes are searchable by name', () => {
  const result = inspect(
    JSON.stringify({
      id: 10,
      year: 2026,
      base: 'EUR',
      rates: { GBP: 0.7, USD: 1.2, MXN: 20 },
      timestamp: 1750000000,
    }),
    'application/json',
  )
  const answer = guidanceFor(result, 'es', 'precio del dólar')
  assert.equal(result.candidates[answer.suggestions[0]].value, 1.2)
  assert.match(answer.fields[answer.suggestions[0]].detail, /USD por EUR/)
  assert.deepEqual(
    guidanceFor(result, 'pt')
      .suggestions.map((i) => result.candidates[i].value)
      .sort(),
    [0.7, 1.2, 20],
  )
  for (const [language, request] of [
    ['es', 'divisas'],
    ['en', 'currency'],
    ['pt', 'câmbio'],
  ]) {
    assert.deepEqual(
      guidanceFor(result, language, request).suggestions.map((i) => result.candidates[i].value),
      [0.7, 1.2, 20],
    )
  }
  assert.deepEqual(guidanceFor(result, 'en', 'banana').suggestions, [])
})
test('a description can find a field beyond the first three and keeps its original index', () => {
  const result = inspect(
    JSON.stringify({
      id: 10,
      year: 2026,
      version: 1,
      products: [
        { ticker: 'ABC', price: 10 },
        { ticker: 'XYZ', price: 17 },
      ],
    }),
    'application/json',
  )
  const answer = guidanceFor(result, 'pt', 'preço de XYZ')
  assert.deepEqual(answer.suggestions, [4])
  assert.equal(result.candidates[answer.suggestions[0]].value, 17)
})

const rates = (rows: [string, string][]) =>
  '<table><thead><tr><th>Currency</th><th>Name</th><th>Spot</th></tr></thead><tbody>' +
  rows.map(([code, spot]) => `<tr><td>${code}</td><td>-</td><td>${spot}</td></tr>`).join('') +
  '</tbody></table>'
test('a table is offered whole, and dates in the text around it are not suggested', () => {
  const rows = ['USD', 'JPY', 'CZK', 'DKK', 'GBP', 'HUF', 'PLN', 'RON', 'SEK', 'CHF'].map(
    (code, i): [string, string] => [code, (1.1 + i).toFixed(4)],
  )
  const result = inspect(
    '<html lang="en"><title>Reference rates</title><body>' +
      '<p>Using the rates for other purposes is discouraged. Updated on 17 December 2026.</p>' +
      rates(rows) +
      '<p>The next release is on January 7.</p></body></html>',
  )
  const { lists, suggestions } = guidanceFor(result, 'en')
  assert.equal(lists.length, 1)
  assert.deepEqual([lists[0].name, lists[0].column], ['Reference rates', 'Spot'])
  assert.deepEqual(
    lists[0].labels,
    rows.map(([code]) => code),
  )
  assert.deepEqual(
    lists[0].rows.map((i) => result.candidates[i].value),
    rows.map(([, spot]) => Number(spot)),
  )
  // The list stands for its rows, and nothing else on the page is data.
  assert.deepEqual(suggestions, [])
  // A short table fits in one oracle, so its rows are suggested too.
  const short = inspect('<html lang="en"><body>' + rates(rows.slice(0, 3)) + '</body></html>')
  const few = guidanceFor(short, 'en')
  assert.deepEqual(few.suggestions, few.lists[0].rows)
})
test('a list of records gives one list for each field, found by the name of its rows', () => {
  const record = (code: string, price: number) => ({
    code,
    price,
    supply: price * 1000,
    created: 1700000000,
    week: [
      [1700000000, price],
      [1700086400, price + 1],
    ],
  })
  const result = inspect(
    JSON.stringify({ records: ['XLM', 'USDC', 'AQUA'].map((code, i) => record(code, i + 0.5)) }),
    'application/json',
  )
  const { lists } = guidanceFor(result, 'en')
  // A week of prices inside each record is a series, not a column.
  assert.deepEqual(
    lists.map((list) => [list.name, list.column, list.labels.join()]),
    [
      ['records', 'Price', 'XLM,USDC,AQUA'],
      ['records', 'Supply', 'XLM,USDC,AQUA'],
      ['records', 'Created', 'XLM,USDC,AQUA'],
    ],
  )
  assert.deepEqual(
    lists[0].rows.map((i) => result.candidates[i].value),
    [0.5, 1.5, 2.5],
  )
})
test('every number that stands out is suggested, however many, and no other', () => {
  const result = inspect(
    '<html lang="en"><body><p>See tariff ODFL 128 for details.</p>' +
      '<p>LTL shipments: 40.82 % this week.</p><p>Container fuel: 62.3 % this week.</p>' +
      '<p>Truckload: 51.1 % this week.</p><p>Diesel is $5.015 per gallon.</p>' +
      '<p>Call 800 432 6335.</p></body></html>',
  )
  const { suggestions } = guidanceFor(result, 'en')
  assert.deepEqual(
    suggestions.map((i) => result.candidates[i].value).sort(),
    [40.82, 5.015, 51.1, 62.3],
  )
  const bare = inspect('<html lang="en"><body><p>Room 12 and room 14 are open.</p></body></html>')
  assert.deepEqual(guidanceFor(bare, 'en').suggestions, [])
})
test('a field takes the meaning of its group, so the price inside a price block is suggested', () => {
  const result = inspect(
    JSON.stringify({
      413150: {
        success: true,
        data: { price_overview: { initial: 3200000, final: 1920000, discount_percent: 40 } },
      },
    }),
    'application/json',
  )
  const { suggestions } = guidanceFor(result, 'en')
  assert.deepEqual(
    suggestions.map((i) => result.candidates[i].value).sort((a, b) => a - b),
    [40, 1920000, 3200000],
  )
})
test('the year in a footer is not offered as the only number of a page', () => {
  const footer = inspect(page('<div id="app"></div><footer>© Example League 2026</footer>'))
  assert.equal(footer.candidates.length, 1)
  assert.deepEqual(guidanceFor(footer, 'en').suggestions, [])
  // A page whose only number is data still offers it.
  const counter = inspect(page('<p>Subscribers 48200</p>'))
  assert.deepEqual(guidanceFor(counter, 'en').suggestions, [0])
})
test('the year of a date picker is not data, and indicators on display are offered', () => {
  // A central bank lists its daily indicators, each in a box of its own after its name,
  // below a calendar whose title is the year. One indicator has no value today.
  const row = (name: string, value: string) =>
    '<li><div class="row"><div class="name"><label>' +
    name +
    '</label></div><div class="value"><label>' +
    value +
    '</label></div><div><a>Ver serie</a></div></div></li>'
  const bank = inspect(
    '<html lang="es"><head><title>Indicadores diarios</title></head><body>' +
      '<label>Seleccione fecha</label><table><tr><td></td><td><div>2026</div></td><td></td></tr></table>' +
      '<ul>' +
      row('Unidad de fomento (UF)', '41.590,13') +
      row('Indice de valor promedio (IVP)', '43.005,41') +
      row('Dólar observado', 'ND') +
      '</ul><footer>Agustinas 1180, Santiago</footer></body></html>',
  )
  const { suggestions, fields } = guidanceFor(bank, 'es')
  const offered = suggestions.map((i) => bank.candidates[i].value)
  assert.deepEqual(
    [...offered].sort((a, b) => a - b),
    [41590.13, 43005.41],
  )
  const uf = suggestions.find((i) => bank.candidates[i].value === 41590.13)!
  assert.match(fields[uf].name, /Unidad de fomento \(UF\)$/)
  // A whole number alone in its box is still not offered for that alone.
  const pages = inspect(page('<nav><a>Page</a><span>2</span></nav><p>Results</p>'))
  assert.deepEqual(guidanceFor(pages, 'en').suggestions, [])
})
test('the figure of each record of an indicators API is offered, first ones first', () => {
  // mindicador.cl lists each indicator as an object with its name and its value.
  const record = (code: string, name: string, value: number) =>
    `"${code}":{"codigo":"${code}","nombre":"${name}","unidad_medida":"Pesos","valor":${value}}`
  const api = inspect(
    '{"version":"1.7.0",' +
      [
        record('uf', 'Unidad de fomento (UF)', 41590.13),
        record('dolar', 'Dólar observado', 1012.7),
        record('tasa_desempleo', 'Tasa de desempleo', 9.98),
      ].join(',') +
      '}',
    'application/json',
  )
  const { suggestions, fields } = guidanceFor(api, 'es')
  assert.deepEqual(
    suggestions.map((i) => api.candidates[i].value),
    [41590.13, 1012.7, 9.98],
  )
  // Each one by the name of its record, instead of three times "value".
  assert.deepEqual(
    suggestions.map((i) => fields[i].name),
    ['Unidad de fomento (UF)', 'Dólar observado', 'Tasa de desempleo'],
  )
})
test('a name that was cut in the middle of a word starts at the next word', () => {
  const words =
    'Indicadores diarios Seleccione fecha Unidad de Reajustabilidad Unidad de fomento (UF)'
  const cut = inspect(page('<p>' + words + ' <b>41.590,13</b> pesos</p>'))
  const name = guidanceFor(cut, 'es').fields[0].name
  assert.equal(cut.candidates[0].locator.kind, 'text')
  assert.ok(!/^\S*adores\b/.test(name), name)
  assert.match(name, /Unidad de fomento \(UF\)$/)
})
test('the prices of an exchange house come before the rates that its headlines mention', () => {
  // The page writes each price in a box of its own, with a sign that names no currency.
  const box = (label: string, price: string) =>
    '<div class="values"><div class="label">' +
    label +
    '</div><div class="val">' +
    price +
    '</div></div>'
  const house = inspect(
    '<html lang="es"><head><title>Dólar hoy</title></head><body>' +
      '<h3>El banco central subió la tasa a 2,75% y el mercado no se inmutó</h3>' +
      '<h2>Dólar blue</h2>' +
      box('Compra', '$1.670') +
      box('Venta', '$1.690') +
      '<p>El Senado aprobó el presupuesto con 24 artículos</p></body></html>',
  )
  const { suggestions } = guidanceFor(house, 'es')
  assert.deepEqual(
    suggestions.map((i) => house.candidates[i].value),
    [1670, 1690, 2.75],
  )
  // The page does not say which currency its sign means, so the number keeps no unit.
  assert.deepEqual(
    suggestions.slice(0, 2).map((i) => house.candidates[i].unit),
    ['', ''],
  )
})
test('a price on display is not put before the sentence that names what the page is about', () => {
  const coin = inspect(
    '<html lang="en"><head><title>Stellar price today</title></head><body>' +
      '<aside><div><span>Gold</span><span>$3,647.43</span></div></aside>' +
      '<p>The live Stellar price today is $0.1208 with a volume that changes by the hour.</p>' +
      '</body></html>',
  )
  assert.deepEqual(
    guidanceFor(coin, 'en').suggestions.map((i) => coin.candidates[i].value),
    [0.1208, 3647.43],
  )
})
test('a number in a box of its own after the name of a currency is a price', () => {
  const quote = (inside: string) =>
    inspect(
      '<html lang="en"><head><title>Example Inc. (EXM) stock</title></head><body>' +
        '<p>Read 12 stories about markets.</p><div><span>USD</span> <h1>Example Inc. (EXM)</h1></div>' +
        inside +
        '</body></html>',
    )
  const shown = quote('<div><span> 337.76 </span><span>+2.99</span></div>')
  assert.deepEqual(
    guidanceFor(shown, 'en').suggestions.map((i) => shown.candidates[i].value),
    [337.76],
  )
  // The same figure inside a sentence is a mention, whatever element wraps it.
  const mentioned = quote(
    '<p>Shares of Example Inc. (EXM) closed the long session of this Friday at <b>337.76</b> again.</p>',
  )
  assert.deepEqual(guidanceFor(mentioned, 'en').suggestions, [])
})
test('an XML feed is read by its rows and fields, like a JSON one', () => {
  const xml = 'application/xml'
  const row = (code: string, buying: string) =>
    '<Currency CrossOrder="0" Kod="' +
    code +
    '"><Isim>' +
    code +
    ' NAME</Isim><ForexBuying>' +
    buying +
    '</ForexBuying></Currency>'
  const feed = (...rows: string[]) =>
    '<?xml version="1.0" encoding="UTF-8"?><Tarih_Date Date="12/18/2026">' +
    rows.join('') +
    '</Tarih_Date>'
  const found = inspect(feed(row('USD', '51.2318'), row('EUR', '54.8819')), xml)
  const usd = found.candidates.find((c) => c.value === 51.2318)!
  assert.deepEqual(usd.locator, { kind: 'json', path: ['Currency', '?Kod=USD', 'ForexBuying'] })
  const [list] = guidanceFor(found, 'en').lists.filter((one) => one.column === 'Forex Buying')
  assert.deepEqual(list.labels, ['USD', 'EUR'])
  // The feed changed order and value. The row is found by its name.
  const later = feed(row('EUR', '55.1'), row('USD', '52.5'))
  assert.equal(pick(later, xml, { locator: usd.locator, decimal: '.', divide: 1 }).value, 52.5)
  // A feed that keeps its numbers in attributes, as the European Central Bank does.
  const cubes =
    '<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01"><Cube><Cube time="2026-12-18">' +
    '<Cube currency="USD" rate="1.0704"/><Cube currency="JPY" rate="172.87"/></Cube></Cube></gesmes:Envelope>'
  const rates = inspect(cubes, 'text/xml')
  assert.deepEqual(
    rates.candidates.map((c) => [c.locator.kind === 'json' && c.locator.path.join(' '), c.value]),
    [
      ['Cube Cube Cube ?currency=USD rate', 1.0704],
      ['Cube Cube Cube ?currency=JPY rate', 172.87],
    ],
  )
  // A recipe written when the feed was read as a page still finds its number in the text.
  const old = { kind: 'text', before: 'USD NAME', after: '' } as const
  assert.equal(pick(later, xml, { locator: old, decimal: '.', divide: 1 }).value, 52.5)
  // A page is still a page, even when it opens like XML.
  const page = inspect('<?xml version="1.0"?><html><body><p>Total 42%</p></body></html>')
  assert.equal(page.candidates[0].locator.kind, 'text')
})
