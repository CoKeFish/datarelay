import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { parse } from '../server/extract'
import { choices, ODFL } from '../src/sources'

const wasm = readFileSync('crates/target/wasm32-unknown-unknown/release/datarelay_browser.wasm')
const { validate, quote } = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports as {
  validate: (value: bigint, previous: bigint, first: number, ...limits: bigint[]) => bigint
  quote: (
    base: bigint,
    value: bigint,
    day: number,
    start: number,
    end: number,
    observedAt: bigint,
    now: bigint,
    maxAge: bigint,
    flags: number,
  ) => bigint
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
test('the shared rule limits the range and the change between readings', () => {
  const check = (value: bigint, previous?: bigint) =>
    validate(value, previous ?? 0n, previous === undefined ? 1 : 0, -1000n, 700n, 200n)
  assert.equal(check(-130n), 0n)
  assert.equal(check(701n), -9n)
  assert.equal(check(-1001n), -9n)
  assert.equal(check(100n, -100n), 0n)
  assert.equal(check(101n, -100n), -10n)
})
const flags = { paid: 1, category: 2, unavailable: 4 }
const payment = ({ base = 1000n, day = 16, age = 0n, value = 6230n, flag = 0 } = {}) =>
  quote(base, value, day, 16, 22, 5000n, 5000n + age, 600n, flag)
test('both period ends apply and amounts round down like the contract', () => {
  assert.equal(payment(), 623n)
  assert.equal(payment({ day: 22, age: 600n }), 623n)
  assert.equal(payment({ base: 10n }), 6n)
})
test('the browser refuses orders with the error codes of the contract', () => {
  assert.equal(payment({ flag: flags.paid }), -101n)
  assert.equal(payment({ base: 0n }), -102n)
  assert.equal(payment({ flag: flags.category }), -105n)
  assert.equal(payment({ flag: flags.unavailable }), -107n)
  for (const age of [-1n, 601n]) assert.equal(payment({ age }), -109n)
  for (const day of [15, 23]) assert.equal(payment({ day }), -110n)
  assert.equal(payment({ value: 10001n }), -111n)
  // The contract reports the first problem, so a paid order never shows another one.
  assert.equal(payment({ flag: flags.paid | flags.category, day: 1 }), -101n)
})
