import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createHandler } from '../server/handler'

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
