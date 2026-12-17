import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { parse } from '../server/extract'
import { choices, ODFL } from '../src/sources'

const wasm = readFileSync('crates/core/target/wasm32-unknown-unknown/release/datarelay_core.wasm')
const { validate, quote } = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports as {
  validate: (kind: number, count: number, amount: bigint, previous: bigint) => number
  quote: (amount: bigint, ...args: number[]) => bigint
}
const freight =
  '<p>CONTAINER SHIPMENTS: Effective Wed 12/16/2026 to Tue 12/22/2026 the container fuel will be as follows: 62.3% (39.9% average one year ago today) (ODFL 705 TARIFF ONLY)</p>'
const ltl = '<p>QUOTE FROM Wed 12/23/26 TO Tue 12/29/26 LTL SHIPMENTS: 40.82%</p>'
test('only known source URLs select a rule', () => {
  assert.deepEqual(choices(ODFL + '#rates'), ['container', 'ltl'])
  assert.deepEqual(choices(ODFL + '?other'), [])
  assert.deepEqual(choices('http://localhost'), [])
})
test('container and LTL rates have distinct periods, evidence and values', () => {
  const a = parse('container', ltl + freight),
    b = parse('ltl', ltl + freight)
  assert.deepEqual([a.start, a.end, a.value], ['2026-12-16', '2026-12-22', 62.3])
  assert.deepEqual([b.start, b.end, b.value], ['2026-12-23', '2026-12-29', 40.82])
  assert.equal(a.hash?.length, 64)
  assert.equal(a.hash, parse('container', freight).hash)
  assert.notEqual(a.hash, b.hash)
})
test('reject a missing tariff, wrong unit, duplicate match or reversed dates', () => {
  for (const html of [
    ltl,
    freight.replace('705', '701'),
    freight.replace('62.3%', '62.3 USD'),
    freight + freight,
    freight.replace('12/16', '12/23'),
  ]) {
    assert.throws(() => parse('container', html))
  }
})
test('select the most recent national fuel price, irrespective of column order', () => {
  const eia =
    '<table><caption>U.S. On-Highway Diesel Fuel Prices*(dollars per gallon)</caption><thead><tr><th>Region</th><th>01/02/27</th><th>12/26/26</th></tr></thead><tbody><tr><td>U.S.</td><td>5.130</td><td>5.000</td></tr></tbody></table>'
  const r = parse('diesel', eia)
  assert.equal(r.value, 5.13)
  assert.equal(r.sourceDate, '2027-01-02')
  assert.throws(() => parse('diesel', eia + eia))
  assert.equal(parse('gas', eia.replace('On-Highway Diesel Fuel', 'Regular Gasoline')).value, 5.13)
})
test('JSON and XML readings check the expected currency or unit', () => {
  const xlm = '{"data":{"base":"XLM","currency":"USD","amount":"0.110"}}'
  assert.equal(parse('xlm', xlm).value, 0.11)
  assert.throws(() => parse('xlm', xlm.replace('USD', 'EUR')))
  const eur = '<Cube time="2026-12-16"><Cube currency="USD" rate="1.0704"/></Cube>'
  assert.equal(parse('eur', eur).value, 1.0704)
  assert.throws(() => parse('eur', eur + eur))
  const temp =
    '{"current_units":{"temperature_2m":"°C"},"current":{"time":"2026-12-16T08:00","temperature_2m":-2}}'
  assert.equal(parse('temp', temp).value, -2)
  assert.throws(() => parse('temp', temp.replace('°C', '°F')))
})
test('Rust checks uniqueness, range and jumps without rejecting cold temperatures', () => {
  const first = -(2n ** 63n)
  assert.equal(validate(1, 1, 62300000n, first), 0)
  assert.equal(validate(1, 2, 62300000n, first), -1)
  assert.equal(validate(1, 1, 101000000n, first), -2)
  assert.equal(validate(3, 1, 0n, first), -2)
  assert.equal(validate(3, 1, 125n, 100n), 0)
  assert.equal(validate(3, 1, 126n, 100n), -3)
  assert.equal(validate(2, 1, -13000000n, first), 0)
  assert.equal(validate(2, 1, -13000000n, 9000000n), -3)
})
const payment = (day = 16, shipment = 1, age = 0, state = 0, base = 100000n) =>
  quote(base, 6230, 1, shipment, day, 16, 22, age, 600, state)
test('Rust accepts both service boundaries and rounds down in cents', () => {
  assert.equal(payment(), 62300n)
  assert.equal(payment(22, 1, 600), 62300n)
  assert.equal(payment(19, 1, 5, 0, 10n), 6n)
})
test('Rust blocks repeats, paused feeds, wrong categories, dates, stale or future readings and invalid amounts', () => {
  assert.equal(payment(16, 1, 2, 1), -4n)
  assert.equal(payment(16, 1, 2, 2), -5n)
  assert.equal(payment(16, 2), -6n)
  for (const d of [15, 23]) assert.equal(payment(d), -7n)
  for (const age of [-1, 601]) assert.equal(payment(16, 1, age), -8n)
  for (const amount of [0n, 100000001n]) assert.equal(payment(16, 1, 0, 0, amount), -9n)
})

test('Rust checks signed API values and percentage changes', () => {
  const first = -(2n ** 63n)
  assert.equal(validate(4, 1, -2400000n, first), 0)
  assert.equal(validate(4, 1, 0n, first), 0)
  assert.equal(validate(4, 1, 200000n, 0n), 0)
  assert.equal(validate(4, 1, -1300000n, -1000000n), -3)
  assert.equal(validate(4, 1, 9000000000000001n, first), -2)
})
