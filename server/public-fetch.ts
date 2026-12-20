// Downloads a public address for the server. It can never reach a private network.
import { lookup } from 'node:dns'
import { BlockList, type LookupFunction } from 'node:net'
import { Agent, fetch } from 'undici'
import { publicHop, publicUrl, Refusal } from '../src/recipe'
import { redact, withKey, type ApiKey } from './keys'

/**
 * Listing the numbers of a page takes memory in proportion to its weight. With the memory
 * of the published server, the longest articles of an encyclopedia fit and 4 MB do not.
 */
const maxMegabytes = 3
const maxBytes = maxMegabytes * 1024 * 1024
const maxRedirects = 3
const timeout = 8500
/** Requests for one address within this time share a download, in milliseconds. */
const reuseFor = 15_000
const maxCached = 100
/** Answers that mean the site does not want this reader, not that it is down. */
const refusals = new Set([401, 403, 407, 429, 451])

// Loopback, private, link-local, shared, reserved and multicast ranges.
const blocked = new BlockList()
const ranges = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const
for (const [network, prefix] of ranges) blocked.addSubnet(network, prefix, 'ipv4')
export const isPublicAddress = (address: string) => !blocked.check(address, 'ipv4')

type Resolved = (error: Error | null, address?: unknown, family?: number) => void
/**
 * Runs when the connection opens, on the addresses it will use. A name that passes one
 * check and later answers with a private address gains nothing.
 */
function publicLookup(hostname: string, options: { all?: boolean }, done: Resolved) {
  lookup(hostname, { all: true, family: 4 }, (error, addresses) => {
    if (error) return done(error)
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address)))
      return done(Error('Not a public address: ' + hostname))
    if (options.all) done(null, addresses)
    else done(null, addresses[0].address, 4)
  })
}
const agent = new Agent({ connect: { lookup: publicLookup as unknown as LookupFunction } })
/** The address to connect to, refused when the name has any private address. */
export const publicAddressOf = (hostname: string) =>
  new Promise<string>((resolve, reject) =>
    publicLookup(hostname, {}, (error, address) =>
      error ? reject(error) : resolve(address as string),
    ),
  )

export type Page = { body: string; contentType: string; time: number }

function decode(bytes: Buffer, contentType: string) {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return bytes.toString('utf8')
  }
}
type Send = (url: string, headers: Record<string, string>) => ReturnType<typeof fetch>
const send: Send = (url, headers) =>
  fetch(url, {
    dispatcher: agent,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeout),
    headers,
  })
/**
 * How the reader names itself to every site: what it is, its version and where to learn
 * about it. Some sites refuse a name without a version, and none is asked to guess.
 */
export const readerName = 'DataRelay/1.0 (+https://github.com/CoKeFish/datarelay)'
/**
 * Follow an address to its answer. `keys` are the keys of this server: each hop gets
 * the key of its own address or none, and the answer comes back without any of them.
 */
export async function download(first: string, keys: ApiKey[] = [], ask = send): Promise<Page> {
  let url = first
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const request = withKey(keys, url)
    const response = await ask(request.url, {
      accept: 'text/html,application/json;q=0.9,*/*;q=0.5',
      'user-agent': readerName,
      ...request.headers,
    })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel()
      // Each hop must be as public as the first address.
      url = publicHop(new URL(location, url).href.split('#')[0])
      continue
    }
    if (refusals.has(response.status))
      throw new Refusal(`The site refused the request with status ${response.status}.`, 'blocked')
    if (!response.ok || !response.body)
      throw new Refusal(`The address answered with status ${response.status}.`, 'unreachable')
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > maxBytes) throw new Refusal(`The page is larger than ${maxMegabytes} MB.`)
      chunks.push(chunk)
    }
    const contentType = response.headers.get('content-type') ?? ''
    const body = redact(decode(Buffer.concat(chunks), contentType), keys)
    return { body, contentType, time: Date.now() }
  }
  throw new Refusal('The address redirects too many times.')
}

const recent = new Map<string, { time: number; page: Promise<Page> }>()
/** Download a public page or JSON answer, with the key of its address if any. */
export function fetchPublic(input: string, keys: ApiKey[] = []): Promise<Page> {
  const url = publicUrl(input)
  const hit = recent.get(url)
  if (hit && Date.now() - hit.time < reuseFor) return hit.page
  const entry = { time: Date.now(), page: download(url, keys) }
  // A page that nobody can reuse any more is only weight.
  for (const [old, { time }] of recent) if (entry.time - time >= reuseFor) recent.delete(old)
  recent.delete(url)
  recent.set(url, entry)
  if (recent.size > maxCached) recent.delete(recent.keys().next().value!)
  // A failure is not worth remembering.
  entry.page.catch(() => recent.get(url) === entry && recent.delete(url))
  return entry.page
}
