import type { IncomingMessage, ServerResponse } from 'node:http'
import { keys, type Key } from '../src/sources'
import { extract } from './extract'
import { createService, type Service } from './service'

type Answer = { status?: number; body: unknown; cache?: string }
class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Extraction errors explain a format change. Anything else stays generic. */
async function readSource(key: string): Promise<Answer> {
  if (!keys.includes(key as Key)) throw new HttpError(404, 'Unknown source.')
  try {
    // The edge answers repeated requests, so visitors cannot overload a publisher.
    return { body: await extract(key as Key), cache: 'public, max-age=0, s-maxage=30' }
  } catch (error) {
    const known = error instanceof Error && error.message.includes('withheld')
    throw new HttpError(
      502,
      known ? error.message : 'Could not reach the publisher. Try again or use a sample.',
    )
  }
}

/**
 * The API of the site, for the Vite server and for the hosted function. A caller can
 * name a reviewed source or a feed number, never a URL or a value.
 */
export function createHandler(parserSha: string, loadKey?: () => Promise<string>) {
  let started: Promise<Service> | undefined
  async function start(load: () => Promise<string>) {
    return createService(await load(), parserSha)
  }
  async function requireService() {
    if (!loadKey) throw new HttpError(503, 'This server has no publishing key.')
    started ??= start(loadKey)
    // A failed start must not be remembered.
    started.catch(() => (started = undefined))
    return started
  }
  async function route(method: string, url: URL): Promise<Answer> {
    const path = url.searchParams.get('path') ?? url.pathname.replace(/^\/api\//, '')
    if (method === 'GET' && path.startsWith('read/')) return readSource(path.slice(5))
    if (method === 'GET' && path === 'service')
      return { body: { address: loadKey ? (await requireService()).address : null } }
    if (method === 'POST' && path === 'publish') {
      const id = url.searchParams.get('id') ?? ''
      if (!/^[1-9]\d{0,9}$/.test(id)) throw new HttpError(400, 'Invalid oracle number.')
      return { body: await (await requireService()).publishNow(BigInt(id)) }
    }
    if (method === 'POST' && path === 'tick') return { body: await (await requireService()).tick() }
    throw new HttpError(404, 'Not found.')
  }
  return async (req: IncomingMessage, res: ServerResponse) => {
    let answer: Answer
    try {
      answer = await route(req.method ?? 'GET', new URL(req.url ?? '/', 'http://localhost'))
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502
      const message = error instanceof Error ? error.message : 'Unexpected error.'
      answer = { status, body: { error: message } }
    }
    res.statusCode = answer.status ?? 200
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', answer.cache ?? 'no-store')
    res.end(JSON.stringify(answer.body))
  }
}
