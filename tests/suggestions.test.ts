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
