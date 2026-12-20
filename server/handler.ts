import { matches, places } from './alternatives'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { decodeSource, locatorKey, Refusal } from '../src/recipe'
import { guidanceFor } from '../src/suggestions'
import { withRecord, type Author, type Description } from './author'
import { limiter, mostItems, parseWanted } from './create'
import { payerActions, type PayerAction } from './deposit'
import { createDirectory } from './directory'
import { fallbackFee } from './fees'
import type { ApiKey } from './keys'
import { keys, type Key } from '../src/sources'
import { note, siteOf } from './log'
import { createReader, failureOf, type NameStore } from './read'
import type { Browse } from './render'
import { isCover } from '../src/deposit'
import { createService, type DepositSetup, type Service } from './service'

type Answer = { status?: number; body: unknown; cache?: string }
class HttpError extends Error {
  status: number
  reason?: string
  /** `cause` is for the log of the server. The visitor gets only the message. */
  constructor(status: number, message: string, reason?: string, cause?: unknown) {
    super(message, { cause })
    this.status = status
    this.reason = reason
  }
}

/** What a request asks for. The hosted function gets it as a parameter. */
const stepOf = (url: URL) => url.searchParams.get('path') ?? url.pathname.replace(/^\/api\//, '')
const messageOf = (error: unknown, otherwise: string) =>
  error instanceof Error ? error.message : otherwise

/** The sites a request is about, for the log. Never the whole address: a visitor wrote it. */
function sitesOf({ searchParams }: URL, body: unknown) {
  const items = (body as { items?: unknown } | undefined)?.items
  const sources = Array.isArray(items) ? items.slice(0, 8).map((item) => item?.source) : []
  const named = [searchParams.get('source'), ...sources]
    .filter((source) => typeof source === 'string')
    .map((source) => decodeSource(source)?.url ?? '')
  const sites = [searchParams.get('url') ?? '', ...named].map(siteOf).filter(Boolean)
  return [...new Set(sites)].join(', ') || undefined
}

// The edge answers repeated requests, so visitors cannot overload a publisher.
const brief = 'public, max-age=0, s-maxage=30'

/** The language of the visitor, for the names that the agent writes. */
const spokenOf = (language: unknown) =>
  ['en', 'es', 'pt'].find((known) => known === language) ?? 'en'
/** How long a listed page serves the agent, in milliseconds, and how many are kept. */
const rememberPage = 3 * 60_000
const mostPages = 10
/** Questions to the agent at the same time, and answers remembered. */
const mostAsking = 4
const mostDescribed = 1000

/** Explain a failure only when the reason is ours. Network errors can name private hosts. */
async function reading(work: () => Promise<unknown>, cache = brief): Promise<Answer> {
  try {
    return { body: await work(), cache }
  } catch (error) {
    if (error instanceof HttpError) throw error
    if (error instanceof Refusal) throw new HttpError(422, error.message, error.reason)
    const reason = failureOf(error)
    const text = reason === 'changed' ? (error as Error).message : 'Could not read the source.'
    throw new HttpError(502, text, reason, error)
  }
}

/** What a POST carries, as JSON. Small on purpose: a request names sources, never data. */
const maxBody = 30_000
async function sentBody(req: IncomingMessage) {
  if (req.method !== 'POST' || !String(req.headers['content-type'] ?? '').includes('json')) return
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBody) throw new HttpError(413, 'The request is too large.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.')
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
  apiKeys: ApiKey[] = [],
  depositSetup?: DepositSetup,
  names?: NameStore,
  /** Where the service remembers the transaction of its last publication of each feed. */
  lastPublications?: NameStore,
) {
  const reader = createReader(browse, apiKeys, names)
  const directory = createDirectory(undefined, reader.nameOf)
  const creations = limiter()
  /** Every step of a deposit asks Trustless Work with this server's key, so steps are counted too. */
  const depositSteps = limiter(120, 5000)
  /** Whether the caller wants the page opened in a browser, which this server may not have. */
  function inBrowser(asked: string) {
    if (asked && !reader.hasBrowser) throw new HttpError(503, 'This server has no browser.')
    return Boolean(asked)
  }
  /** Pages just listed, so the agent works on what the visitor saw without another download. */
  const listed = new Map<string, { at: number; page: ReturnType<typeof reader.examine> }>()
  function examine(url: string, deep: boolean, again = false) {
    const key = (deep ? 'browser ' : '') + url
    const known = listed.get(key)
    if (known && !again && Date.now() - known.at < rememberPage) return known.page
    const entry = { at: Date.now(), page: reader.examine(url, deep) }
    listed.delete(key)
    listed.set(key, entry)
    if (listed.size > mostPages) listed.delete(listed.keys().next().value!)
    // A failure is not worth remembering.
    entry.page.catch(() => listed.get(key) === entry && listed.delete(key))
    return entry.page
  }
  /** Every answer of the agent costs its operator, so they are counted. */
  const questions = limiter(60, 600)
  let asking = 0
  async function askAgent<T>(caller: string, question: (agent: Author) => Promise<T>) {
    if (!author) throw new HttpError(503, 'This server has no agent.')
    if (asking >= mostAsking) throw new HttpError(429, 'The agent is busy. Try again shortly.')
    if (!questions.allow(caller)) throw new HttpError(429, 'Too many requests. Try later.')
    asking++
    try {
      return await question(author).catch((error) => {
        throw new HttpError(502, 'The agent did not answer.', undefined, error)
      })
    } finally {
      asking--
    }
  }
  async function suggest(
    url: string,
    request: string,
    language: string,
    deep: boolean,
    caller: string,
  ) {
    if (!author) throw new HttpError(503, 'This server has no agent.')
    if (!request.trim()) throw new HttpError(400, 'Describe the number you need.')
    const { shown, context } = await examine(url, deep)
    const about = { site: new URL(url).hostname, context }
    const suggestion = await askAgent(caller, (agent) =>
      agent.pick(request, shown.candidates, about, spokenOf(language)),
    )
    return {
      suggestion: suggestion ?? null,
      locator: suggestion ? shown.candidates[suggestion.index]?.locator : undefined,
    }
  }
  /** What the agent said of each number, so the same one is not paid for twice. */
  const described = new Map<string, Description>()
  /** The name, unit and scale of the numbers a visitor chose. They come as recipes. */
  async function describe(body: unknown, caller: string) {
    if (!author) throw new HttpError(503, 'This server has no agent.')
    const { sources, language } = (body ?? {}) as Record<string, unknown>
    if (!Array.isArray(sources) || !sources.length || sources.length > mostItems)
      throw new HttpError(400, 'Send the numbers to describe.')
    const spoken = spokenOf(language)
    const recipes = sources.map((source) =>
      typeof source === 'string' ? decodeSource(source) : null,
    )
    const keyOf = (i: number) => spoken + ' ' + sources[i]
    const pages = new Map<string, number[]>()
    recipes.forEach((recipe, i) => {
      if (!recipe) throw new HttpError(400, 'Invalid source.')
      if (described.has(keyOf(i))) return
      const page = (recipe.via ?? '') + ' ' + recipe.url
      pages.set(page, [...(pages.get(page) ?? []), i])
    })
    await Promise.all(
      [...pages.values()]
        .map(async (items) => {
          const { url, via } = recipes[items[0]]!
          const { shown, context } = await examine(url, via === 'browser')
          const at = new Map(shown.candidates.map((c) => [locatorKey(c.locator), c]))
          const known = items.filter((i) => at.has(locatorKey(recipes[i]!.locator)))
          if (!known.length) return
          const chosen = known.map((i) => at.get(locatorKey(recipes[i]!.locator))!)
          const lines = withRecord(chosen, shown.candidates)
          const about = { site: new URL(url).hostname, context }
          const answers = await askAgent(caller, (agent) => agent.describe(lines, about, spoken))
          answers.forEach((answer, n) => answer && described.set(keyOf(known[n]), answer))
        })
        .map((work) =>
          // Without the agent the visitor still gets the names and units that the rules found.
          work.catch((error) => note('describe', error)),
        ),
    )
    const answers = sources.map((_, i) => described.get(keyOf(i)) ?? null)
    while (described.size > mostDescribed) described.delete(described.keys().next().value!)
    return { descriptions: answers }
  }
  let started: Promise<Service> | undefined
  let round: ReturnType<Service['tick']> | undefined
  async function start(load: () => Promise<string>) {
    const read = (origin: Parameters<typeof reader.readOrigin>[0]) =>
      reader.readOrigin(origin, 'publish')
    return createService(await load(), parserSha, read, depositSetup, lastPublications)
  }
  async function requireService() {
    if (!loadKey) throw new HttpError(503, 'This server has no publishing key.')
    started ??= start(loadKey)
    // A failed start must not be remembered.
    started.catch(() => (started = undefined))
    return started
  }
  async function route(method: string, url: URL, caller = '', body?: unknown): Promise<Answer> {
    const path = stepOf(url)
    const param = (name: string) => url.searchParams.get(name) ?? ''
    if (method === 'GET' && path === 'places')
      return reading(() => places(param('city'), param('lang')))
    if (method === 'GET' && path === 'matches') return reading(() => matches(param('league')))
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
          const { shown: result } = await examine(param('url'), deep, true)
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
      return reading(
        () => suggest(param('url'), param('request'), param('lang'), deep, caller),
        'no-store',
      )
    }
    if (method === 'POST' && path === 'describe')
      return reading(() => describe(body, caller), 'no-store')
    if (method === 'GET' && path === 'picture') {
      inBrowser('1')
      if (!param('text')) throw new HttpError(400, 'Name the number to frame.')
      const mark = { before: param('before'), text: param('text') }
      return reading(() => reader.picture(param('url'), mark))
    }
    if (method === 'GET' && path === 'directory') return reading(() => directory.list())
    if (method === 'GET' && path === 'service') {
      const service = loadKey ? await requireService() : undefined
      const address = service?.address ?? null
      const fees = service?.fee() ?? { feePerReading: fallbackFee() }
      const offers = { agent: Boolean(author), browser: reader.hasBrowser }
      // With a key, the server creates public oracles and pays the fees of passkey wallets.
      const signs = Boolean(loadKey)
      // With a key at Trustless Work as well, anyone can deposit the cost of an oracle's updates.
      const deposits = signs && Boolean(depositSetup)
      return { body: { address, ...offers, ...fees, creates: signs, wallets: signs, deposits } }
    }
    if (path === 'deposit' || path.startsWith('deposit/')) {
      const deposits = depositSetup && (await requireService()).deposits
      if (!deposits) throw new HttpError(503, 'This server takes no deposits.')
      const sent = (body ?? {}) as Record<string, unknown>
      const feed = Number(method === 'GET' ? param('feed') : sent.feed)
      const cover = String(method === 'GET' ? param('cover') : sent.cover)
      try {
        const isStep = method === 'POST' && ['deposit/send', 'deposit/call'].includes(path)
        if (isStep && !depositSteps.allow(caller))
          throw new HttpError(429, 'Too many requests. Try later.')
        if (method === 'POST' && path === 'deposit/send')
          return { body: await deposits.relay(sent.xdr) }
        if (!Number.isSafeInteger(feed) || feed < 1)
          throw new HttpError(400, 'Invalid oracle number.')
        if (method === 'GET' && path === 'deposit')
          return { body: { deposit: await deposits.state(feed, param('payer')) } }
        if (method === 'GET' && path === 'deposit/quote' && isCover(cover))
          return { body: await deposits.quote(feed, cover) }
        if (method === 'POST' && path === 'deposit/open' && isCover(cover)) {
          // Creating an escrow costs this service a fee, so it is limited like a creation.
          if (!creations.allow(caller)) throw new HttpError(429, 'Too many requests. Try later.')
          if (typeof sent.total !== 'number' || !Number.isFinite(sent.total) || sent.total <= 0)
            throw new HttpError(400, 'Review the deposit amount first.')
          return { body: await deposits.open(feed, cover, sent.payer, sent.refunder, sent.total) }
        }
        const action = sent.action as PayerAction
        if (method === 'POST' && path === 'deposit/call' && payerActions.includes(action))
          return { body: await deposits.prepare(sent.contract, action, Number(sent.index)) }
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(400, messageOf(error, 'Request refused.'), undefined, error)
      }
      throw new HttpError(400, 'Invalid deposit request.')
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
    if (method === 'POST' && path === 'create') {
      const service = await requireService()
      let wanted
      try {
        wanted = parseWanted(body)
      } catch (error) {
        throw new HttpError(400, (error as Error).message)
      }
      if (!creations.allow(caller, wanted.origins.length))
        throw new HttpError(429, 'Too many oracles were created from this connection. Try later.')
      try {
        return { body: await service.create(wanted) }
      } catch (error) {
        if (error instanceof Refusal) throw new HttpError(422, error.message, error.reason)
        throw new HttpError(502, messageOf(error, 'Could not create it.'), undefined, error)
      }
    }
    if (method === 'POST' && path.startsWith('wallet/')) {
      const service = await requireService()
      const sent = (body ?? {}) as Record<string, unknown>
      const text = (name: string) => (typeof sent[name] === 'string' ? (sent[name] as string) : '')
      try {
        if (path === 'wallet/deploy') {
          if (!creations.allow(caller)) throw new HttpError(429, 'Too many requests. Try later.')
          return { body: { hash: await service.deployWallet(text('xdr')) } }
        }
        if (path === 'wallet/prepare') {
          const wanted = parseWanted(body)
          if (!creations.allow(caller, wanted.origins.length))
            throw new HttpError(429, 'Too many oracles were created from this connection.')
          return { body: await service.prepareOwned(text('wallet'), wanted) }
        }
        if (path === 'wallet/submit') {
          const signed = Array.isArray(sent.auth) ? sent.auth.map(String) : []
          return { body: await service.submitOwned(text('token'), signed) }
        }
      } catch (error) {
        if (error instanceof HttpError) throw error
        if (error instanceof Refusal) throw new HttpError(422, error.message, error.reason)
        throw new HttpError(400, messageOf(error, 'Request refused.'), undefined, error)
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
    // Some addresses cannot be read, such as "//". Those lead nowhere, like any unknown one.
    const asked = req.url ?? '/'
    const local = 'http://localhost'
    const url = new URL(URL.canParse(asked, local) ? asked : '/', local)
    let body: unknown
    try {
      const forwarded = String(req.headers['x-forwarded-for'] ?? '')
        .split(',')[0]
        .trim()
      const caller = forwarded || req.socket?.remoteAddress || 'unknown'
      body = await sentBody(req)
      answer = await route(req.method ?? 'GET', url, caller, body)
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502
      const reason = error instanceof HttpError ? error.reason : undefined
      answer = { status, body: { error: messageOf(error, 'Unexpected error.'), reason } }
      // An address that does not exist says nothing about this service.
      if (status !== 404) note(stepOf(url), error, { status, reason, site: sitesOf(url, body) })
    }
    res.statusCode = answer.status ?? 200
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', answer.cache ?? 'no-store')
    res.end(JSON.stringify(answer.body))
  }
}
