// What the public directory shows for each oracle of the registry. Everything comes from
// the chain except the names: the page or the agent of the server gave them. Nobody has to
// sign in to read it.
import { decodeSource, figureKey, locatorText, type Locator } from './recipe'
import { refreshSeconds } from './rule'
import { keys, sources, type Key } from './sources'

/** The name that the agent gave a number, in the languages it was asked in. */
export type Names = Partial<Record<'en' | 'es' | 'pt', string>>
export type Listed = {
  id: number
  owner: string
  publisher: string
  category: string
  source: string
  unit: string
  /** Seconds a reading stays valid. */
  maxAge: number
  paused: boolean
  /** How many readings were published. */
  seq: number
  /** The last reading, even after it expired. */
  value?: number
  /** When it was observed, in seconds. */
  at?: number
  group?: { id: number; name: string }
  /** What the page calls the number: the row of a table and the heading of its column. */
  label?: string
  names?: Names
}
export type Directory = { registry: string; updated: number; feeds: Listed[] }

/** The current reading can be used: it exists, the oracle runs and the reading is not too old. */
export const isFresh = (item: Listed, now: number) =>
  !item.paused && item.at !== undefined && now - item.at <= item.maxAge
export const checkedEvery = (item: Listed) => refreshSeconds(item.maxAge)

/** Steps of a JSON address that only hold other data and say nothing about the number. */
export const holders = new Set([
  'data',
  '_embedded',
  'records',
  'results',
  'result',
  'items',
  'rows',
])
const spaced = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
const metrics = { price: 'Price', original: 'Price before discount', discount: 'Discount' }

/**
 * Where the number is, the way a person would say it. Nothing is invented: every word
 * comes from the rule on the chain. `locatorText` stays as the exact position.
 */
/**
 * A cell that holds a code and a site, such as "XLM" and "stellar.org", reads as one word
 * once its text is joined. Show the two apart.
 */
const apart = (text: string) => text.replace(/([A-Z0-9]{2})(?=[a-z]{3})/g, '$1 ')
export function nameOf(locator: Locator, label?: string) {
  if (locator.kind === 'offer') return metrics[locator.metric] + ' · package ' + locator.packageId
  // The reader of the server knows the heading of the column. The rule only has its number.
  if (locator.kind === 'table') {
    const row = [locator.row, locator.table].filter(Boolean).join(' · ')
    return apart(label || row || locatorText(locator))
  }
  if (locator.kind !== 'json') return label || locatorText(locator)
  const key = locator.path.at(-1) ?? ''
  // The record of the number has a name of its own, such as "Unidad de fomento (UF)".
  if (label) return figureKey.test(key) ? label : label + ' · ' + spaced(key)
  const parts = locator.path
    // A row step such as "?code=AQUA" is known by its value.
    .map((step) => (step.startsWith('?') ? step.slice(step.indexOf('=') + 1) : step))
    .filter((step) => !holders.has(step))
    .map(spaced)
    .filter(Boolean)
  // "uf · valor" says no more than "uf".
  if (parts.length > 1 && figureKey.test(key)) parts.pop()
  return parts.length ? parts.join(' · ') : locatorText(locator)
}

/** Field names that many price services share. Alone they do not say the price of what. */
const bare = /^(amount|close|last|price|rate|value)$/i
/** The market that an address names, such as "XLM-USD" or "xlmusd". */
const market =
  /[/=]([a-z]{3,5})[-_]?(usd|usdc|usdt|eur|gbp|jpy|brl|clp|cop|mxn|ars|try)(?=[/&.]|$)/i
export function priceMarket(field: string, url: string) {
  const pair = bare.test(field) && market.exec(url)
  if (pair) return { base: pair[1].toUpperCase(), quote: pair[2].toUpperCase() }
}
function named(title: string, url: string) {
  const pair = priceMarket(title, url)
  if (!pair) return title
  const name = `${pair.base} / ${pair.quote}`
  return figureKey.test(title) ? name : name + ' · ' + title
}
/** The name of a number: its own, with the market of its address when that says too little. */
export const titleOf = (locator: Locator, url: string, label?: string) =>
  named(nameOf(locator, label), url)

/** What an oracle reads, in words: where the number is, and on which site. */
export function describeListed({ category, source, label, names }: Listed, language = 'en') {
  const key = keys.find((k) => k === category) as Key | undefined
  if (key) return { title: sources[key].field, host: sources[key].org, url: sources[key].url }
  const recipe = category === 'web' ? decodeSource(source) : null
  if (!recipe) return { title: category, host: '', url: '' }
  return {
    title: names?.[language as keyof Names] ?? titleOf(recipe.locator, recipe.url, label),
    host: new URL(recipe.url).hostname,
    url: recipe.url,
    browser: recipe.via === 'browser',
    position: locatorText(recipe.locator),
  }
}

/** Two oracles read the same data when their rules name the same number of the same page. */
const sameNumber = (item: Listed) => [item.category, item.source].join('\n')
const hasUnit = (item: Listed) => item.unit !== 'unitless'
/**
 * The unit is a label of whoever created the oracle. A copy without one joins the copies that
 * have it. Copies that name different units stay apart: nobody can tell which one is right.
 */
function byUnit(same: Listed[]) {
  const units = new Set(same.filter(hasUnit).map((item) => item.unit))
  if (units.size < 2) return [same]
  return [...new Set(same.map((item) => item.unit))].map((unit) =>
    same.filter((item) => item.unit === unit),
  )
}
export type Row = { item: Listed; copies: Listed[] }

/**
 * One row for each piece of data. Anyone can register an oracle, so the same number is
 * often registered many times. The row shows the copy a contract should prefer: one with
 * a reading in force, then one the service keeps updated, then one that says its unit, then the
 * one with most readings.
 */
export function collapse(feeds: Listed[], now: number, service?: string): Row[] {
  const rank = (item: Listed) => [
    isFresh(item, now) ? 0 : 1,
    item.publisher === service ? 0 : 1,
    hasUnit(item) ? 0 : 1,
    -item.seq,
    item.id,
  ]
  const better = (a: Listed, b: Listed) => {
    const x = rank(a)
    const y = rank(b)
    const at = x.findIndex((value, i) => value !== y[i])
    return at < 0 ? 0 : x[at] - y[at]
  }
  const groups = new Map<string, Listed[]>()
  for (const item of feeds)
    groups.set(sameNumber(item), [...(groups.get(sameNumber(item)) ?? []), item])
  return [...groups.values()].flatMap(byUnit).map((group) => {
    const [item, ...copies] = group.sort(better)
    return { item, copies }
  })
}

/** Readings in force first, then the oracles with most readings, then the oldest. */
export const inOrder = (rows: Row[], now: number) =>
  rows.sort(
    (a, b) =>
      Number(isFresh(b.item, now)) - Number(isFresh(a.item, now)) ||
      b.item.seq - a.item.seq ||
      a.item.id - b.item.id,
  )
