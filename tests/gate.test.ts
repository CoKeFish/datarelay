import { strict as assert } from 'node:assert'
import { connect } from 'node:net'
import { after, before, test } from 'node:test'
import { startGate } from '../server/gate'

let gate: Awaited<ReturnType<typeof startGate>>
before(async () => void (gate = await startGate()))
after(() => gate.close())

/** The first line that the gate answers to a raw request. */
const answer = (request: string) =>
  new Promise<string>((resolve, reject) => {
    const socket = connect(gate.port, '127.0.0.1', () => socket.write(request + '\r\n\r\n'))
    socket.once('data', (data) => {
      resolve(String(data).split('\r\n')[0])
      socket.destroy()
    })
    socket.once('error', reject)
  })

test('the browser cannot leave for a private address, another port or plain HTTP', async () => {
  const targets = ['127.0.0.1:443', 'localhost:443', '[::1]:443', '10.0.0.5:443', 'app:443']
  for (const target of [...targets, 'example.org:80', 'example.org:8443', 'printer.local:443'])
    assert.equal(
      await answer(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}`),
      'HTTP/1.1 403 Forbidden',
    )
  const plain = await answer('GET http://example.org/ HTTP/1.1\r\nHost: example.org')
  assert.equal(plain, 'HTTP/1.1 403 Forbidden')
})
