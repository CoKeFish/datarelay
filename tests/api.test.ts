import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { endpoint, apiExample, discover, extractField, pathText, snapshot } from '../src/api'

test('custom API requests accept public HTTPS endpoints without known credentials', () => {
  assert.equal(endpoint(apiExample), apiExample)
  for (const s of [
    'http://weather.example.org',
    'https://localhost/',
    'https://[::1]/',
    'https://127.0.0.1',
    'https://a:b@weather.example.org',
    'https://host.internal',
    'https://example.com?api_key=secret',
    'https://example.com?access_token=secret',
  ]) {
    assert.throws(() => endpoint(s))
  }
})
test('find signed values, zero, decimal strings and array fields without flattening dotted keys', () => {
  const fields = discover(apiExample, {
    'a.b': 0,
    a: { b: -2.01 },
    rows: [{ n: '3.14' }],
    ok: true,
    empty: '',
    invalid: null,
    tiny: 1e-7,
    huge: 1e12,
  })
  assert.deepEqual(
    fields.map((c) => [pathText(c.api.path), c.value]),
    [
      ['$["a.b"]', 0],
      ['$.a.b', -2.01],
      ['$.rows["0"].n', 3.14],
    ],
  )
  assert.equal(discover(apiExample, Array(110).fill(1)).length, 100)
})
test('read only approved paths, blocking missing fields or changed types independently', async () => {
  const data = await snapshot(apiExample, true)
  const [eur, gbp] = discover(apiExample, data.body).filter((c) => c.api.path[0] === 'rates')
  const next = { ...data, body: { rates: { GBP: 0.78 } } }
  await assert.rejects(extractField(eur.api, next), /missing/)
  await assert.rejects(extractField(eur.api, { ...data, body: { rates: { EUR: '0.95' } } }), /type/)
  const r = await extractField(gbp.api, next)
  assert.equal(r.time, data.time)
  assert.equal(r.value, 0.78)
  assert.equal(r.hash?.length, 64)
  assert.equal(r.evidence, '$.rates.GBP = 0.78')
  assert.equal(r.sample, true)
})
test('one browser GET serves concurrent fields and no credentials accompany it', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, apiExample)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    return Response.json({ rates: { EUR: 0.9, GBP: 0.8 } })
  })
  const [one, two] = await Promise.all([snapshot(apiExample), snapshot(apiExample)])
  assert.equal(one, two)
  assert.equal(request.mock.callCount(), 1)
  await snapshot(apiExample)
  assert.equal(request.mock.callCount(), 2)
})
test('reject non-JSON responses, oversize content and failed requests', async (t) => {
  const results = [
    new Response('not json'),
    Response.json({ v: 'X'.repeat(1_000_000) }),
    new Response(null, { status: 429 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => results.shift())
  for (const message of [/JSON API/, /1 MB/, /429/])
    await assert.rejects(snapshot(apiExample), message)
})
