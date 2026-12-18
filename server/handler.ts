import type { IncomingMessage, ServerResponse } from 'node:http'
import { decodeSource, Refusal } from '../src/recipe'
import { guidanceFor } from '../src/suggestions'
import type { Author } from './author'
import { createDirectory } from './directory'
import { keys, type Key } from '../src/sources'
import { createReader, failureOf } from './read'
import type { Browse } from './render'
import { createService, type Service } from './service'

type Answer = { status?: number; body: unknown; cache?: string }
class HttpError extends Error {
  status: number
  reason?: string
  constructor(status: number, message: string, reason?: string) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

// The edge answers repeated requests, so visitors cannot overload a publisher.
const brief = 'public, max-age=0, s-maxage=30'

/** Explain a failure only when the reason is ours. Network errors can name private hosts. */
async function reading(work: () => Promise<unknown>, cache = brief): Promise<Answer> {
  try {
    return { body: await work(), cache }
  } catch (error) {
    if (error instanceof HttpError) throw error
    if (error instanceof Refusal) throw new HttpError(422, error.message, error.reason)
    const reason = failureOf(error)
    const text = reason === 'changed' ? (error as Error).message : 'Could not read the source.'
    throw new HttpError(502, text, reason)
  }
}

/**
 * The API of the site, for the Vite server and for the hosted function. A caller can
 * name a reviewed source, a public address or a feed number, never a value.
 */
export function createHandler(
  parserSha: string,
  loadKey?: () => Promise<string>,
  author?: Author,
  browse?: Browse,
) {
  const reader = createReader(browse)
  const directory = createDirectory()
  /** Whether the caller wants the page opened in a browser, which this server may not have. */
  function inBrowser(asked: string) {
    if (asked && !reader.hasBrowser) throw new HttpError(503, 'This server has no browser.')
    return Boolean(asked)
  }
  let asking = false
  /** One request at a time: every answer of the agent costs its operator. */
  async function suggest(url: string, request: string, deep: boolean) {
    if (!author) throw new HttpError(503, 'This server has no agent.')
    if (!request.trim()) throw new HttpError(400, 'Describe the number you need.')
    if (asking) throw new HttpError(429, 'The agent is busy. Try again shortly.')
    asking = true
    try {
      const { shown, context } = await reader.examine(url, deep)
      const suggestion = await author(request, shown.candidates, context).catch(() => {
        throw new HttpError(502, 'The agent did not answer.')
      })
      return {
        suggestion: suggestion ?? null,
        locator: suggestion ? shown.candidates[suggestion.index]?.locator : undefined,
      }
    } finally {
      asking = false
    }
  }
  let started: Promise<Service> | undefined
  let round: ReturnType<Service['tick']> | undefined
  async function start(load: () => Promise<string>) {
    return createService(await load(), parserSha, reader.readOrigin)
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
    const param = (name: string) => url.searchParams.get(name) ?? ''
    if (method === 'GET' && path.startsWith('read/')) {
      const key = path.slice(5) as Key
      if (!keys.includes(key)) throw new HttpError(404, 'Unknown source.')
      return reading(() => reader.readOrigin({ key }))
    }
    if (method === 'GET' && path === 'read') {
      const recipe = decodeSource(param('source'))
      if (!recipe) throw new HttpError(400, 'Invalid source.')
      return reading(() => reader.readOrigin({ key: 'web', web: { ...recipe, unit: '' } }))
    }
    if (method === 'GET' && path === 'inspect') {
      const deep = inBrowser(param('browser'))
      return reading(
        async () => {
          const result = await reader.inspect(param('url'), deep)
          return {
            ...result,
            guidance: guidanceFor(result, param('lang'), param('request').slice(0, 300)),
          }
        },
        param('request') ? 'no-store' : brief,
      )
    }
    if (method === 'GET' && path === 'suggest') {
      const deep = inBrowser(param('browser'))
      return reading(() => suggest(param('url'), param('request'), deep), 'no-store')
    }
    if (method === 'GET' && path === 'picture') {
      inBrowser('1')
      if (!param('text')) throw new HttpError(400, 'Name the number to frame.')
      const mark = { before: param('before'), text: param('text') }
      return reading(() => reader.picture(param('url'), mark))
    }
    if (method === 'GET' && path === 'directory') return reading(() => directory.list())
    if (method === 'GET' && path === 'service') {
      const address = loadKey ? (await requireService()).address : null
      return { body: { address, agent: Boolean(author), browser: reader.hasBrowser } }
    }
    if (method === 'POST' && path === 'publish') {
      const number = param('group') || param('id')
      if (!/^[1-9]\d{0,9}$/.test(number)) throw new HttpError(400, 'Invalid oracle number.')
      const service = await requireService()
      const target = BigInt(number)
      return {
        body: await (param('group') ? service.publishGroupNow(target) : service.publishNow(target)),
      }
    }
    if (method === 'POST' && path === 'tick') {
      const service = await requireService()
      // Two clocks can call at once. They share one round instead of racing.
      round ??= service.tick().finally(() => (round = undefined))
      return { body: await round }
    }
    throw new HttpError(404, 'Not found.')
  }
  return async (req: IncomingMessage, res: ServerResponse) => {
    let answer: Answer
    try {
      answer = await route(req.method ?? 'GET', new URL(req.url ?? '/', 'http://localhost'))
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502
      const message = error instanceof Error ? error.message : 'Unexpected error.'
      const reason = error instanceof HttpError ? error.reason : undefined
      answer = { status, body: { error: message, reason } }
    }
    res.statusCode = answer.status ?? 200
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', answer.cache ?? 'no-store')
    res.end(JSON.stringify(answer.body))
  }
}
