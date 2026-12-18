// The only way out for the browser: HTTPS to public addresses. The name is resolved here
// and the connection goes to the address that was checked, so a page cannot reach a
// private network by redirecting, by its own requests or by changing what a name answers.
import { createServer } from 'node:http'
import { connect, type AddressInfo, type Socket } from 'node:net'
import { publicUrl } from '../src/recipe'
import { publicAddressOf } from './public-fetch'

const refuse = (socket: Socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')

/** A proxy on a local port. `allowance` bounds what one page can download, in bytes. */
export async function startGate(allowance = 40_000_000, labHosts?: ReadonlySet<string>) {
  let session: { spent: number; localAddress?: string } = { spent: 0 }
  const open = new Set<Socket>()
  // Plain HTTP never leaves.
  const server = createServer((_, res) => void res.writeHead(403).end())
  server.on('connect', async (req, client: Socket, head: Buffer) => {
    client.on('error', () => client.destroy())
    const [, host = '', port] = /^([^:[\]]+):(\d+)$/.exec(req.url ?? '') ?? []
    try {
      if (port !== '443') throw Error('Only HTTPS leaves.')
      publicUrl(`https://${host}/`)
      const page = session
      if (labHosts && !labHosts.has(host)) throw Error('Outside the lab.')
      const address = await publicAddressOf(host)
      // An outstanding DNS lookup must never inherit the next page's route or budget.
      if (client.destroyed || session !== page) return client.destroy()
      const upstream = connect({ port: 443, host: address, localAddress: page.localAddress })
      open.add(upstream)
      const close = () => {
        open.delete(upstream)
        upstream.destroy()
        client.destroy()
      }
      upstream.on('error', close).on('close', close)
      client.on('close', close)
      upstream.on('data', (chunk: Buffer) => {
        if (page !== session) return
        page.spent += chunk.length
        if (page.spent > allowance) for (const socket of open) socket.destroy()
      })
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        upstream.write(head)
        upstream.pipe(client)
        client.pipe(upstream)
      })
    } catch {
      refuse(client)
    }
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  function reset(localAddress?: string) {
    session = { spent: 0, localAddress }
    for (const socket of open) socket.destroy()
  }
  return {
    port: (server.address() as AddressInfo).port,
    /** A new page starts with the whole allowance. */
    reset,
    close: () => {
      reset()
      server.close()
    },
  }
}
