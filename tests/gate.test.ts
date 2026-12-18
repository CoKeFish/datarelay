import { strict as assert } from 'node:assert'
import dns from 'node:dns'
import { syncBuiltinESMExports } from 'node:module'
import net, { connect, type TcpNetConnectOpts } from 'node:net'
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

test('the gate binds the chosen source address and screens subresources before lookup', async (t) => {
  const scoped = await startGate(undefined, new Set(['source.example.org']))
  const direct = net.connect
  const seen: TcpNetConnectOpts[] = []
  const lookups: string[] = []
  // Intercept the two system calls only for this test. Nothing reaches the internet.
  const lookup = t.mock.method(
    dns,
    'lookup',
    (
      host: string,
      _options: unknown,
      done: (err: null, entries: { address: string; family: number }[]) => void,
    ) => {
      lookups.push(host)
      done(null, [{ address: '203.0.113.5', family: 4 }])
    },
  )
  const outbound = t.mock.method(net, 'connect', (options: TcpNetConnectOpts) => {
    seen.push(options)
    throw Error('End of test connection')
  })
  syncBuiltinESMExports()
  try {
    async function attempt(host: string) {
      const socket = direct(scoped.port, '127.0.0.1')
      try {
        socket.write(`CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\n\r\n`)
        for await (const chunk of socket) assert.match(String(chunk), /^HTTP\/1.1 403/)
      } finally {
        socket.destroy()
      }
    }
    await attempt('outside.example.org')
    for (const ip of ['192.0.2.1', '192.0.2.2', undefined]) {
      scoped.reset(ip)
      await attempt('source.example.org')
    }
    assert.deepEqual(lookups, Array(3).fill('source.example.org'))
    assert.deepEqual(
      seen.map((hit) => hit.localAddress),
      ['192.0.2.1', '192.0.2.2', undefined],
    )
    assert.ok(seen.every((hit) => hit.host === '203.0.113.5' && hit.port === 443))
  } finally {
    outbound.mock.restore()
    lookup.mock.restore()
    syncBuiltinESMExports()
    scoped.close()
  }
})
