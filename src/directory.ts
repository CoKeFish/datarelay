// What the public directory shows for each oracle of the registry. Everything comes from
// the chain: nobody has to sign in to read it, and no name is invented for it.
import { decodeSource, locatorText } from './recipe'
import { refreshSeconds } from './rule'
import { keys, sources, type Key } from './sources'

export type Listed = {
  id: number
  owner: string
  publisher: string
  category: string
  source: string
  unit: string
  /** Seconds a reading stays valid. A check is due three times in that span. */
  maxAge: number
  paused: boolean
  /** How many readings were published. */
  seq: number
  /** The last reading, even after it expired. */
  value?: number
  /** When it was observed, in seconds. */
  at?: number
  group?: { id: number; name: string }
}
export type Directory = { registry: string; updated: number; feeds: Listed[] }

/** The current reading can be used: it exists, the oracle runs and the reading is not too old. */
export const isFresh = (item: Listed, now: number) =>
  !item.paused && item.at !== undefined && now - item.at <= item.maxAge
export const checkedEvery = (item: Listed) => refreshSeconds(item.maxAge)

/** What an oracle reads, in words: where the number is, and on which site. */
export function describeListed({ category, source }: Listed) {
  const key = keys.find((k) => k === category) as Key | undefined
  if (key) return { title: sources[key].field, host: sources[key].org, url: sources[key].url }
  const recipe = category === 'web' ? decodeSource(source) : null
  if (!recipe) return { title: category, host: '', url: '' }
  return {
    title: locatorText(recipe.locator),
    host: new URL(recipe.url).hostname,
    url: recipe.url,
    browser: recipe.via === 'browser',
  }
}
