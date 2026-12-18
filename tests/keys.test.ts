import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Response } from 'undici'
import { keyFor, parseKeys, redact, withKey, type ApiKey } from '../server/keys'
import { download } from '../server/public-fetch'

const secret = 'k-0123456789abcdef'
const keys: ApiKey[] = [
  {
    host: 'api.example.com',
    path: '/v1/prices',
    header: 'Authorization',
    value: 'Bearer ' + secret,
  },
  { host: 'api.example.com', path: '/v1/prices/vip', header: 'X-Api-Key', value: 'vip-' + secret },
  { host: 'data.example.org', path: '/', query: 'apikey', value: secret },
]

test('keys are read from a list, and a mistake names the entry without showing the key', () => {
  assert.deepEqual(parseKeys(''), [])
  assert.deepEqual(parseKeys(JSON.stringify(keys)), keys)
  const one = (entry: object) => () => parseKeys(JSON.stringify([keys[0], entry]))
  const good = { host: 'api.example.com', path: '/', header: 'X-Api-Key', value: secret }
  for (const [entry, word] of [
    [{ ...good, host: 'API.example.com' }, 'host'],
    [{ ...good, host: 'localhost' }, 'host'],
    [{ ...good, path: 'v1' }, 'path'],
    [{ ...good, path: undefined }, 'path'],
    [{ ...good, query: 'apikey' }, 'one of the two'],
    [{ ...good, header: undefined }, 'one of the two'],
    [{ ...good, header: 'Cookie' }, 'header'],
    [{ ...good, header: 'Bad Header' }, 'header'],
    [{ ...good, value: 'short' }, 'value'],
    [{ ...good, value: secret + '\r\nX-Other: 1' }, 'value'],
  ] as const) {
    assert.throws(one(entry), (error: Error) => {
      assert.match(error.message, /entry 2/)
      assert.ok(error.message.includes(word), error.message)
      assert.ok(!error.message.includes(secret), 'the key is in the message')
      return true
    })
  }
  assert.throws(() => parseKeys('{'), /not valid JSON/)
  assert.throws(() => parseKeys('{}'), /must be a list/)
})

test('a key belongs to one host and to the addresses under its path', () => {
  const header = (address: string) => keyFor(keys, address)?.header
  assert.equal(header('https://api.example.com/v1/prices'), 'Authorization')
  assert.equal(header('https://api.example.com/v1/prices/items?id=7'), 'Authorization')
  // The longest path wins.
  assert.equal(header('https://api.example.com/v1/prices/vip/7'), 'X-Api-Key')
  assert.equal(header('https://api.example.com./v1/prices'), 'Authorization')
  for (const other of [
    'https://api.example.com/v1/prices-internal',
    'https://api.example.com/v1/account',
    'https://example.com/v1/prices',
    'https://evil-api.example.com/v1/prices',
    'https://api.example.com.evil.org/v1/prices',
  ])
    assert.equal(keyFor(keys, other), undefined, other)
})

test('a key travels in a header or in the address, as its API expects', () => {
  assert.deepEqual(withKey(keys, 'https://api.example.com/v1/prices/a'), {
    url: 'https://api.example.com/v1/prices/a',
    headers: { Authorization: 'Bearer ' + secret },
  })
  assert.deepEqual(withKey(keys, 'https://data.example.org/rates?base=USD&apikey=mine'), {
    url: 'https://data.example.org/rates?base=USD&apikey=' + secret,
    headers: {},
  })
  assert.deepEqual(withKey(keys, 'https://www.example.net/page'), {
    url: 'https://www.example.net/page',
    headers: {},
  })
})

type Sent = { url: string; headers: Record<string, string> }
/** Answers in order, and remembers what was asked. */
function answering(...answers: Response[]) {
  const sent: Sent[] = []
  const ask = async (url: string, headers: Record<string, string>) => {
    sent.push({ url, headers })
    return answers.shift()!
  }
  return { sent, ask }
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } })

test('a key never follows a redirect to another host', async () => {
  const { sent, ask } = answering(redirect('https://mirror.example.net/prices'), json({ price: 5 }))
  const page = await download('https://api.example.com/v1/prices/a', keys, ask)
  assert.equal(page.body, '{"price":5}')
  assert.equal(sent[0].headers.Authorization, 'Bearer ' + secret)
  assert.equal(sent[1].url, 'https://mirror.example.net/prices')
  assert.ok(!JSON.stringify(sent[1]).includes(secret), 'the key went to another host')
})

test('an answer that repeats the request comes back without the key', async () => {
  const echo = {
    args: { apikey: secret },
    url: 'https://data.example.org/rates?apikey=' + secret,
    rate: 4.2,
  }
  const { sent, ask } = answering(json(echo))
  const page = await download('https://data.example.org/rates', keys, ask)
  assert.equal(sent[0].url, 'https://data.example.org/rates?apikey=' + secret)
  assert.ok(!page.body.includes(secret))
  assert.deepEqual(JSON.parse(page.body), {
    args: { apikey: '[key]' },
    url: 'https://data.example.org/rates?apikey=[key]',
    rate: 4.2,
  })
  assert.equal(redact('Authorization: Bearer ' + secret, keys), 'Authorization: [key]')
})

test('an address without a key is asked as before', async () => {
  const { sent, ask } = answering(json({ price: 5 }))
  await download('https://www.example.net/page', keys, ask)
  assert.deepEqual(Object.keys(sent[0].headers).sort(), ['accept', 'user-agent'])
})
