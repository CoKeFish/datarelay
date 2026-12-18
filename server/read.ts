// Reads any origin: a reviewed parser, or a recipe that travels with the rule.
import { createHash } from 'node:crypto'
import { Refusal, type Inspection, type Spot } from '../src/recipe'
import type { Origin } from '../src/rule'
import type { Reading } from '../src/sources'
import { extract } from './extract'
import { findNumbers, pick } from './page'
import { fetchPublic } from './public-fetch'
import type { Browse, Opened } from './render'

/** The browser lists at most this many numbers of one address. */
const listed = 1000
/** A page that a browser opened is kept this long for a reading, in milliseconds. */
const fresh = 15_000
/** Longer while its owner chooses: an agent must see the same list that the owner sees. */
const choosing = 120_000
const maxKept = 20

/**
 * The readers of a server. `browse` is present when the server has a browser for the
 * pages that draw their numbers with scripts.
 */
export function createReader(browse?: Browse) {
  const kept = new Map<string, { time: number; page: Promise<Opened> }>()
  function opened(url: string, maxAge: number) {
    if (!browse) throw new Refusal('This page needs a browser, and this server has none.')
    const hit = kept.get(url)
    if (hit && Date.now() - hit.time < maxAge) return hit.page
    const entry = { time: Date.now(), page: browse(url) }
    kept.delete(url)
    kept.set(url, entry)
    if (kept.size > maxKept) kept.delete(kept.keys().next().value!)
    // A failure is not worth remembering.
    entry.page.catch(() => kept.get(url) === entry && kept.delete(url))
    return entry.page
  }
  /** The text of an address and its kind, through the browser when the recipe says so. */
  async function textOf(url: string, inBrowser: boolean, maxAge: number) {
    if (!inBrowser) return { ...(await fetchPublic(url)), data: undefined, labProfile: undefined }
    const { html, data, labProfile } = await opened(url, maxAge)
    return { body: html, contentType: 'text/html', time: Date.now(), data, labProfile }
  }

  /** The numbers of an address, and the start of its text for an agent to understand them. */
  async function examine(url: string, inBrowser = false) {
    const page = await textOf(url, inBrowser, choosing)
    const result = findNumbers(page.body, page.contentType)
    const { title, decimal, candidates, context } = result
    const shown: Inspection = {
      title,
      decimal,
      total: candidates.length,
      candidates: candidates.slice(0, listed),
    }
    if ('baseCurrency' in result && result.baseCurrency) shown.baseCurrency = result.baseCurrency
    if (inBrowser) Object.assign(shown, { via: 'browser', data: page.data })
    return { shown, context }
  }

  async function readOrigin(
    origin: Origin,
    purpose: 'preview' | 'publish' = 'preview',
  ): Promise<Reading> {
    if (origin.key !== 'web') return extract(origin.key)
    const { web } = origin
    const page = await textOf(web.url, web.via === 'browser', fresh)
    // A rotated region can change the currency or the decimal mark of the same URL.
    if (purpose === 'publish' && page.labProfile)
      throw new Refusal('Browser lab results cannot be published.', 'blocked')
    const { value, evidence, spot } = pick(page.body, page.contentType, web)
    const hash = createHash('sha256').update(evidence).digest('hex')
    return { value, evidence, time: page.time, sample: false, hash, spot }
  }

  return {
    hasBrowser: Boolean(browse),
    examine,
    inspect: async (url: string, inBrowser = false) => (await examine(url, inBrowser)).shown,
    readOrigin,
    /** A picture of the page as the browser shows it, with the number framed. */
    async picture(url: string, mark: Spot) {
      if (!browse) throw new Refusal('This server has no browser.')
      const { shot, marked } = await browse(url, { mark, shot: true })
      return { image: 'data:image/jpeg;base64,' + shot, marked }
    },
  }
}
export type SourceReader = ReturnType<typeof createReader>

export type Failure = 'changed' | 'blocked' | 'unreachable'
/**
 * The guard: sorts a failed reading, so an owner knows whether to approve a new rule,
 * find another source or just wait. Nothing is published in any of the three cases.
 */
export function failureOf(error: unknown): Failure {
  if (error instanceof Refusal && (error.reason === 'changed' || error.reason === 'blocked'))
    return error.reason
  // The reviewed parsers report a changed page in their message.
  return error instanceof Error && error.message.includes('withheld') ? 'changed' : 'unreachable'
}
