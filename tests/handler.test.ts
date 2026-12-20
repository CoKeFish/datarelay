import { strict as assert } from 'node:assert'
import { createServer, get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import type { Author } from '../server/author'
import { createHandler } from '../server/handler'
import type { Browse } from '../server/render'
import { encodeSource } from '../src/recipe'

const server = createServer(createHandler('parser'))
let base = ''
before(async () => {
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`
})
after(() => server.close())
const status = async (path: string, method = 'GET') => (await fetch(base + path, { method })).status

test('callers can only name a reviewed source', async () => {
  assert.equal(await status('read/unknown'), 404)
  assert.equal(await status('read/' + encodeURIComponent('https://example.com')), 404)
  assert.equal(await status('read/container', 'POST'), 404)
})
test('without a key the server says so and publishes nothing', async () => {
  assert.equal((await (await fetch(base + 'service')).json()).address, null)
  assert.equal(await status('publish?id=1', 'POST'), 503)
  assert.equal(await status('tick', 'POST'), 503)
})
test('the API checks the JSON byte limit before starting the service', async () => {
  const post = (body: string) =>
    fetch(base + 'create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
  // At the limit, the request reaches the service check on this keyless server.
  const fits = JSON.stringify('é'.repeat(14_999))
  assert.equal(Buffer.byteLength(fits), 30_000)
  assert.equal((await post(fits)).status, 503)
  const over = await post(fits + ' ')
  assert.equal(over.status, 413)
  assert.equal(over.headers.get('cache-control'), 'no-store')
  const malformed = await post('{"private":"sample"')
  assert.equal(malformed.status, 400)
  assert.deepEqual(await malformed.json(), { error: 'The request is not valid JSON.' })
})
test('a browser connection error stays private and cannot be cached', async () => {
  const browse: Browse = async () => {
    throw Error('Could not connect to worker.internal')
  }
  const failed = createServer(createHandler('parser', undefined, undefined, browse))
  await new Promise<void>((ready) => failed.listen(0, '127.0.0.1', ready))
  try {
    const api = `http://127.0.0.1:${(failed.address() as AddressInfo).port}/api/`
    const response = await fetch(api + 'inspect?browser=1&url=https%3A%2F%2Fexample.org')
    assert.equal(response.status, 502)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), {
      error: 'Could not read the source.',
      reason: 'unreachable',
    })
  } finally {
    failed.close()
  }
})
test('without a key at Trustless Work the server takes no deposits', async () => {
  assert.equal((await (await fetch(base + 'service')).json()).deposits, false)
  assert.equal(await status('deposit?feed=1'), 503)
  assert.equal(await status('deposit/quote?feed=1&cover=hour'), 503)
  assert.equal(await status('deposit/open', 'POST'), 503)
})
test('an address is checked before anything is downloaded', async () => {
  for (const address of ['', 'http://example.org/', 'https://localhost/', 'https://127.0.0.1/'])
    assert.equal(await status('inspect?url=' + encodeURIComponent(address)), 422, address)
  assert.equal(await status('read?source=' + encodeURIComponent('https://example.org/')), 400)
  assert.equal(await status('inspect?url=x', 'POST'), 404)
})
test('without an agent the server says so', async () => {
  assert.equal((await (await fetch(base + 'service')).json()).agent, false)
  assert.equal(await status('suggest?url=https%3A%2F%2Fexample.org%2F&request=price'), 503)
})
test('publishing needs a POST and a feed number', async () => {
  assert.equal(await status('publish?id=1'), 404)
  for (const id of ['', '0', '-1', '1e3', 'x'])
    assert.equal(await status('publish?id=' + id, 'POST'), 400)
})
test('without a browser the server says so', async () => {
  assert.equal((await (await fetch(base + 'service')).json()).browser, false)
  assert.equal(await status('inspect?url=https%3A%2F%2Fexample.org%2F&browser=1'), 503)
  assert.equal(await status('picture?url=https%3A%2F%2Fexample.org%2F&text=5'), 503)
})
test('a page drawn by scripts is listed, read and pictured through the browser', async () => {
  const asked: Parameters<Browse>[] = []
  const browse: Browse = async (...call) => {
    asked.push(call)
    const html = '<html lang="es"><table><tr><td>Leche</td><td>$ 4.350</td></tr></table></html>'
    const data = [{ url: 'https://example.org/api/prices', numbers: 12 }]
    return { html, data, marked: true, shot: 'AAAA' }
  }
  const drawn = createServer(createHandler('parser', undefined, undefined, browse))
  await new Promise<void>((ready) => drawn.listen(0, '127.0.0.1', ready))
  const api = `http://127.0.0.1:${(drawn.address() as AddressInfo).port}/api/`
  const get = async (path: string) => (await fetch(api + path)).json()
  try {
    const address = 'https://example.org/prices'
    const page = encodeURIComponent(address)
    const found = await get(`inspect?url=${page}&browser=1`)
    assert.equal(found.via, 'browser')
    assert.deepEqual(found.data, [{ url: 'https://example.org/api/prices', numbers: 12 }])
    assert.equal(found.candidates[0].value, 4350)
    assert.deepEqual(found.guidance.suggestions, [0])
    assert.equal(found.guidance.fields[0].name, 'Leche')
    const query = await get('inspect?url=' + page + '&browser=1&lang=es&request=otra')
    assert.deepEqual(query.guidance.suggestions, [])
    assert.equal(query.candidates.length, 1)
    const { locator } = found.candidates[0]
    const source = encodeSource({ url: address, locator, decimal: ',', divide: 1, via: 'browser' })
    assert.equal((await get('read?source=' + encodeURIComponent(source))).value, 4350)
    const picture = await get(
      `picture?url=${page}&before=Leche&text=${encodeURIComponent('$ 4.350')}`,
    )
    assert.deepEqual(picture, { image: 'data:image/jpeg;base64,AAAA', marked: true })
    assert.deepEqual(asked.at(-1), [
      address,
      { mark: { before: 'Leche', text: '$ 4.350' }, shot: true },
    ])
    assert.equal((await fetch(api + `picture?url=${page}`)).status, 400)
    assert.equal((await get('service')).browser, true)
  } finally {
    drawn.close()
  }
})

test('a failed request leaves one line in the log, without who asked or the whole address', async (t) => {
  const lines = t.mock.method(console, 'error', () => {})
  const page = encodeURIComponent('http://127.0.0.1:9/private?name=ana')
  assert.ok((await status('inspect?url=' + page)) >= 400)
  assert.equal(lines.mock.callCount(), 1)
  const [text] = lines.mock.calls[0].arguments as unknown as [string]
  const line = JSON.parse(text)
  assert.equal(line.step, 'inspect')
  assert.equal(line.site, '127.0.0.1:9')
  assert.doesNotMatch(text, /ana|private|"caller"/)
  // Bots ask for addresses that do not exist all day long. Those would bury the rest.
  assert.equal(await status('nothing-here'), 404)
  assert.equal(lines.mock.callCount(), 1)
})
test('an address that cannot be read is answered instead of stopping the server', async () => {
  const { port } = server.address() as AddressInfo
  const answer = await new Promise<number | undefined>((done, fail) =>
    get({ host: '127.0.0.1', port, path: '//' }, (res) => {
      res.resume()
      done(res.statusCode)
    }).on('error', fail),
  )
  assert.equal(answer, 404)
})

test('the agent writes the recipe of every chosen number, once, and never without limit', async () => {
  const cells = ['Dollar', 'Euro'].map((name) => `<tr><td>${name}</td><td>51.23</td></tr>`)
  let opened = 0
  const browse: Browse = async () => {
    opened++
    const html = `<table><tr><th>Name</th><th>Buying</th></tr>${cells.join('')}</table>`
    return { html, data: [], marked: true }
  }
  const asked: { lines: string[]; site: string; language: string }[] = []
  let broken = false
  let pages = 0
  const author: Author = {
    pick: async () => undefined,
    async relevant(candidates, lists, { site }) {
      pages++
      assert.deepEqual([candidates.length, lists[0].rows.length, site], [2, 2, 'example.org'])
      return { numbers: [{ index: 1, divide: 1, unit: 'TRY', name: 'Euro' }], lists: [0] }
    },
    async describe(candidates, { site }, language) {
      if (broken) throw Error('no quota')
      asked.push({ lines: candidates.map(({ label }) => label), site, language })
      return candidates.map(({ label }) => ({ divide: 1, unit: 'TRY', name: 'One ' + label }))
    },
  }
  const smart = createServer(createHandler('parser', undefined, author, browse))
  await new Promise<void>((ready) => smart.listen(0, '127.0.0.1', ready))
  const api = `http://127.0.0.1:${(smart.address() as AddressInfo).port}/api/`
  const sourceOf = (row: string, path = '') =>
    encodeSource({
      url: 'https://example.org/' + path,
      via: 'browser',
      decimal: '.',
      divide: 1,
      locator: { kind: 'table', table: '', tableNth: 0, row, rowNth: 0, column: 1 },
    })
  const describe = (sources: unknown, language = 'es') =>
    fetch(api + 'describe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sources, language }),
    })
  const said = async (...sources: string[]) => (await (await describe(sources)).json()).descriptions
  try {
    await fetch(api + 'inspect?browser=1&url=' + encodeURIComponent('https://example.org/'))
    // What matters on the page is asked once for everyone who opens it.
    const relevant = async () =>
      (
        await fetch(api + 'relevant?browser=1&url=' + encodeURIComponent('https://example.org/'))
      ).json()
    const { numbers, lists } = await relevant()
    assert.deepEqual(numbers, [
      {
        divide: 1,
        unit: 'TRY',
        name: 'Euro',
        locator: { kind: 'table', table: '', tableNth: 0, row: 'Euro', rowNth: 0, column: 1 },
      },
    ])
    assert.equal(lists.length, 1)
    await relevant()
    assert.equal(pages, 1)
    const both = [sourceOf('Dollar'), sourceOf('Euro')]
    const answers = await said(...both)
    assert.deepEqual(
      answers.map(({ name, unit }: { name: string; unit: string }) => [name, unit]),
      [
        ['One Dollar', 'TRY'],
        ['One Euro', 'TRY'],
      ],
    )
    // One question for both, about the page that was already listed.
    assert.deepEqual(asked, [{ lines: ['Dollar', 'Euro'], site: 'example.org', language: 'es' }])
    assert.equal(opened, 1)
    // The same numbers again, and a position that the page does not have, cost nothing.
    assert.deepEqual(await said(...both, sourceOf('Yen')), [...answers, null])
    assert.equal(asked.length, 1)
    assert.equal((await describe(['not a source'])).status, 400)
    assert.equal((await describe([])).status, 400)
    assert.equal((await describe(Array(9).fill(both[0]))).status, 400)
    // Without an answer the visitor goes on with what the rules found.
    broken = true
    assert.deepEqual(await said(sourceOf('Euro', 'other')), [null])
    broken = false
    // One connection cannot spend the quota of the operator.
    for (let i = 0; i < 70; i++) await describe([sourceOf('Euro', String(i))])
    assert.ok(asked.length <= 60)
    assert.deepEqual(await said(sourceOf('Euro', 'more')), [null])
  } finally {
    smart.close()
  }
  assert.equal(await status('describe', 'POST'), 503)
  assert.equal(await status('relevant?url=https%3A%2F%2Fexample.org%2F'), 503)
})
