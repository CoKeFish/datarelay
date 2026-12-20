// What the agent says about the numbers that were found: which ones matter, which one a
// visitor means, and the name, unit and scale of each one chosen. Its answers cost the
// operator, so they are counted and remembered.
import { decodeSource, locatorKey, type Candidate, type Locator } from '../src/recipe'
import { guidanceFor, rankFields } from '../src/suggestions'
import { withRecord, type Author, type Description } from './author'
import { limiter, mostItems } from './create'
import { HttpError } from './http-error'
import { note } from './log'
import type { SourceReader } from './read'

/** Lines shown to the agent. More would mostly add noise and cost. */
const offered = 200
/** Rows of each table that go first among those lines: the agent picks the table, not the row. */
const rowsShown = 3
const mostLists = 20
/** Questions to the agent at the same time, and answers remembered. */
const mostAsking = 8
const mostDescribed = 1000
const mostRelevant = 300
const rememberRelevant = 6 * 3600_000

type Examine = (url: string, deep: boolean) => ReturnType<SourceReader['examine']>
type Page = { url: string; deep: boolean; language: string }
/** Numbers by their position, which stays when the page is read again, and lists by name. */
type Relevance = {
  numbers: (Description & { locator: Locator })[]
  lists: { name: string; column: string }[]
}

/** The language of the visitor, for the names that the agent writes. */
const spokenOf = (language: unknown) =>
  ['en', 'es', 'pt'].find((known) => known === language) ?? 'en'
/** Keep to the limit of lines, with `first` among them, in the order of the page. */
function linesToShow(candidates: Candidate[], first: number[]) {
  const chosen = new Set(first.slice(0, offered))
  for (let i = 0; i < candidates.length && chosen.size < offered; i++) chosen.add(i)
  return [...chosen].sort((a, b) => a - b)
}

export function createAdvice(author: Author | undefined, examine: Examine) {
  const questions = limiter(60, 600)
  let asking = 0
  async function ask<T>(caller: string, question: (agent: Author) => Promise<T>) {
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
  const aboutOf = (url: string, context: string) => ({ site: new URL(url).hostname, context })

  /** The number that a visitor describes. */
  async function suggest({ url, deep, language }: Page, request: string, caller: string) {
    if (!author) throw new HttpError(503, 'This server has no agent.')
    if (!request.trim()) throw new HttpError(400, 'Describe the number you need.')
    const { shown, context } = await examine(url, deep)
    const spoken = spokenOf(language)
    const { fields } = guidanceFor(shown, spoken)
    const matches = rankFields(shown.candidates, fields, request.slice(0, 300), shown.title)
    const lines = linesToShow(shown.candidates, matches)
    const numbers = lines.map((i) => shown.candidates[i])
    const found = await ask(caller, (agent) =>
      agent.pick(request, numbers, aboutOf(url, context), spoken),
    )
    if (!found) return { suggestion: null }
    const index = lines[found.index]
    return { suggestion: { ...found, index }, locator: shown.candidates[index].locator }
  }

  const relevances = new Map<string, { at: number; answer: Promise<Relevance> }>()
  async function askRelevant({ url, deep, language }: Page, caller: string): Promise<Relevance> {
    const { shown, context } = await examine(url, deep)
    const spoken = spokenOf(language)
    const guidance = guidanceFor(shown, spoken)
    const lists = guidance.lists.slice(0, mostLists)
    const tops = lists.flatMap(({ rows }) => rows.slice(0, rowsShown))
    const lines = linesToShow(shown.candidates, [...guidance.suggestions, ...tops])
    const numbers = lines.map((i) => shown.candidates[i])
    const found = await ask(caller, (agent) =>
      agent.relevant(numbers, lists, aboutOf(url, context), spoken),
    )
    return {
      numbers: found.numbers.map(({ index, ...description }) => ({
        ...description,
        locator: numbers[index].locator,
      })),
      lists: found.lists.map((i) => ({ name: lists[i].name, column: lists[i].column })),
    }
  }
  /** What matters on a page. It is asked once for everyone who opens the same page. */
  function relevant(page: Page, caller: string) {
    if (!author) throw new HttpError(503, 'This server has no agent.')
    const key = [spokenOf(page.language), page.deep ? 'browser' : '', page.url].join(' ')
    const known = relevances.get(key)
    if (known && Date.now() - known.at < rememberRelevant) return known.answer
    const entry = { at: Date.now(), answer: askRelevant(page, caller) }
    relevances.delete(key)
    relevances.set(key, entry)
    if (relevances.size > mostRelevant) relevances.delete(relevances.keys().next().value!)
    // A failure is not worth remembering.
    entry.answer.catch(() => relevances.get(key) === entry && relevances.delete(key))
    return entry.answer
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
    async function describePage(items: number[]) {
      const { url, via } = recipes[items[0]]!
      const { shown, context } = await examine(url, via === 'browser')
      const at = new Map(shown.candidates.map((c) => [locatorKey(c.locator), c]))
      const known = items.filter((i) => at.has(locatorKey(recipes[i]!.locator)))
      if (!known.length) return
      const chosen = known.map((i) => at.get(locatorKey(recipes[i]!.locator))!)
      const lines = withRecord(chosen, shown.candidates)
      const answers = await ask(caller, (agent) =>
        agent.describe(lines, aboutOf(url, context), spoken),
      )
      answers.forEach((answer, n) => answer && described.set(keyOf(known[n]), answer))
    }
    await Promise.all(
      [...pages.values()].map((items) =>
        // Without the agent the visitor still gets the names and units that the rules found.
        describePage(items).catch((error) => note('describe', error)),
      ),
    )
    const answers = sources.map((_, i) => described.get(keyOf(i)) ?? null)
    while (described.size > mostDescribed) described.delete(described.keys().next().value!)
    return { descriptions: answers }
  }
  return { suggest, relevant, describe }
}
