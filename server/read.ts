import { compareTemperature } from './alternatives'
// Reads any origin: a reviewed parser, or a recipe that travels with the rule.
import { createHash } from 'node:crypto'
import { encodeSource, Refusal, type Inspection, type Locator, type Spot } from '../src/recipe'
import type { Origin } from '../src/rule'
import { sources, type Key, type Reading } from '../src/sources'
import { parse } from './extract'
import { findNumbers, pick } from './page'
import { keyFor, type ApiKey } from './keys'
import { fetchPublic } from './public-fetch'
import type { Browse, Opened } from './render'

/** The browser lists at most this many numbers of one address. */
const listed = 1000
/** A page that a browser opened is kept this long for a reading, in milliseconds. */
const fresh = 15_000
/** Longer while its owner chooses: an agent must see the same list that the owner sees. */
const choosing = 120_000
const maxKept = 20
/** Names of numbers remembered, each a few dozen characters. */
const maxNamed = 2000

/** The words a page must show for a recipe to find its number: the row, or the text before it. */
function expected(locator: Locator) {
  if (locator.kind === 'table') return locator.row || undefined
  if (locator.kind === 'text') return locator.before.slice(-40).trim() || undefined
}

/** Where the names of the numbers are kept between starts, when a server has a place for them. */
export type NameStore = {
  load: () => Record<string, string>
  save: (all: Record<string, string>) => void | Promise<void>
}

/** A key goes with a download only. The browser loads what a page tells it to. */
export function createReader(browse?: Browse, keys: ApiKey[] = [], names?: NameStore) {
  const kept = new Map<string, { time: number; page: Promise<Opened> }>()
  /**
   * What the source calls each number that was read: the row of a cell and the heading of
   * its column, or the name beside a figure. A rule only holds the position, so the
   * directory asks here. Kept between starts, so a restart does not bring back "column 3"
   * until the next reading.
   */
  const named = new Map(Object.entries(names?.load() ?? {}).slice(-maxNamed))
  function remember(source: string, label: string) {
    if (named.get(source) === label) return
    named.delete(source)
    if (named.size >= maxNamed) named.delete(named.keys().next().value!)
    named.set(source, label)
    return names?.save(Object.fromEntries(named))
  }
  function opened(url: string, maxAge: number, expect?: string) {
    if (!browse) throw new Refusal('This page needs a browser, and this server has none.')
    const hit = kept.get(url)
    if (hit && Date.now() - hit.time < maxAge) return hit.page
    const entry = { time: Date.now(), page: browse(url, { expect }) }
    // A page kept longer than anyone may reuse it is only weight.
    for (const [old, { time }] of kept) if (entry.time - time >= choosing) kept.delete(old)
    kept.delete(url)
    kept.set(url, entry)
    if (kept.size > maxKept) kept.delete(kept.keys().next().value!)
    // A failure is not worth remembering.
    entry.page.catch(() => kept.get(url) === entry && kept.delete(url))
    return entry.page
  }
  /** The text of an address and its kind, through the browser when the recipe says so. */
  async function textOf(url: string, inBrowser: boolean, maxAge: number, expect?: string) {
    if (!inBrowser)
      return { ...(await fetchPublic(url, keys)), data: undefined, labProfile: undefined }
    const { html, data, labProfile } = await opened(url, maxAge, expect)
    return { body: html, contentType: 'text/html', time: Date.now(), data, labProfile }
  }

  /** The numbers of an address, and the start of its text for an agent to understand them. */
  async function examine(url: string, inBrowser = false) {
    const page = await textOf(url, inBrowser, choosing)
    const host = new URL(url).hostname
    const result = findNumbers(page.body, page.contentType, undefined, host)
    const { title, decimal, candidates, context } = result
    const shown: Inspection = {
      title,
      decimal,
      total: candidates.length,
      candidates: candidates.slice(0, listed),
    }
    if ('baseCurrency' in result && result.baseCurrency) shown.baseCurrency = result.baseCurrency
    if (inBrowser) Object.assign(shown, { via: 'browser', data: page.data })
    else if (keyFor(keys, url)) shown.keyed = true
    return { shown, context }
  }

  /**
   * A reviewed source is downloaded like any other page, by the reader that names itself,
   * and then read by its reviewed parser. A site that refuses the reader counts as blocked.
   */
  async function readReviewed(key: Key): Promise<Reading> {
    const page = await fetchPublic(sources[key].url, keys)
    return { ...parse(key, page.body), time: page.time }
  }
  async function readOrigin(
    origin: Origin,
    purpose: 'preview' | 'publish' = 'preview',
  ): Promise<Reading> {
    if (origin.key !== 'web') return readReviewed(origin.key)
    const { web } = origin
    const inBrowser = web.via === 'browser'
    const expect = expected(web.locator)
    // A rotated region can change the currency or the decimal mark of the same URL.
    const refuseLab = (profile?: string) => {
      if (purpose === 'publish' && profile)
        throw new Refusal('Browser lab results cannot be published.', 'blocked')
    }
    let page = await textOf(web.url, inBrowser, fresh, expect)
    refuseLab(page.labProfile)
    let found: ReturnType<typeof pick>
    try {
      found = pick(page.body, page.contentType, web)
    } catch (error) {
      // A page drawn by scripts can be caught half drawn. Open it once more before
      // telling its owner that it changed.
      if (!inBrowser || !(error instanceof Refusal) || error.reason !== 'changed') throw error
      page = await textOf(web.url, true, 0, expect)
      refuseLab(page.labProfile)
      found = pick(page.body, page.contentType, web)
    }
    const { value, spot, label, name } = found
    const title = web.locator.kind === 'table' ? label : name
    if (title) await remember(encodeSource(web), title)
    const checked = web.check ? await compareTemperature(web, page.body, value) : undefined
    const evidence = checked?.evidence ?? found.evidence
    const hash = createHash('sha256').update(evidence).digest('hex')
    return { value, evidence, time: page.time, sample: false, hash, spot, ...checked }
  }

  return {
    hasBrowser: Boolean(browse),
    examine,
    inspect: async (url: string, inBrowser = false) => (await examine(url, inBrowser)).shown,
    readOrigin,
    /** The words of the source for the number that a rule points at, once it was read. */
    nameOf: (source: string) => named.get(source),
    /** A picture of the page as the browser shows it, with the number framed. */
    async picture(url: string, mark: Spot) {
      if (!browse) throw new Refusal('This server has no browser.')
      const { shot, marked } = await browse(url, { mark, shot: true })
      return { image: 'data:image/jpeg;base64,' + shot, marked }
    },
  }
}
export type SourceReader = ReturnType<typeof createReader>

export type Failure = 'changed' | 'blocked' | 'unreachable' | 'disagreement'
/**
 * The guard: sorts a failed reading, so an owner knows whether to approve a new rule,
 * find another source or just wait. A disagreement also withholds the publication.
 */
export function failureOf(error: unknown): Failure {
  if (
    error instanceof Refusal &&
    (error.reason === 'changed' || error.reason === 'blocked' || error.reason === 'disagreement')
  )
    return error.reason
  // The reviewed parsers report a changed page in their message.
  return error instanceof Error && error.message.includes('withheld') ? 'changed' : 'unreachable'
}
