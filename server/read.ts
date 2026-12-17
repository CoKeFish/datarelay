// Reads any origin: a reviewed parser, or a recipe that travels with the rule.
import { createHash } from 'node:crypto'
import { Refusal, type Inspection } from '../src/recipe'
import type { Origin } from '../src/rule'
import type { Reading } from '../src/sources'
import { extract } from './extract'
import { findNumbers, pick } from './page'
import { fetchPublic } from './public-fetch'

/** The browser lists at most this many numbers of one address. */
const listed = 400

/** The numbers of an address, and the start of its text for an agent to understand them. */
export async function examine(url: string) {
  const page = await fetchPublic(url)
  const { title, decimal, candidates, context } = findNumbers(page.body, page.contentType)
  const shown: Inspection = {
    title,
    decimal,
    total: candidates.length,
    candidates: candidates.slice(0, listed),
  }
  return { shown, context }
}
export const inspect = async (url: string) => (await examine(url)).shown

export async function readOrigin(origin: Origin): Promise<Reading> {
  if (origin.key !== 'web') return extract(origin.key)
  const page = await fetchPublic(origin.web.url)
  const { value, evidence, spot } = pick(page.body, page.contentType, origin.web)
  const hash = createHash('sha256').update(evidence).digest('hex')
  return { value, evidence, time: page.time, sample: false, hash, spot }
}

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
