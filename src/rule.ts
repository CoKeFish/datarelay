import { encodeSource, type WebField } from './recipe'
import { sources, type Key, type Reading } from './sources'
import { defaultField, precision, units } from './template'

// What an oracle reads: a reviewed preset, or one number of any public address.
export type Origin = { key: Key; web?: never } | { key: 'web'; web: WebField }
export type Limits = { min: bigint; max: bigint; maxDelta: bigint }

export const webDecimals = 6
const webBound = 9_000_000_000n * 10n ** BigInt(webDecimals)

export const decimalsOf = (key: Origin['key']) => (key === 'web' ? webDecimals : precision(key))

/** Convert a decimal reading to the integer stored on-chain, refusing to lose digits. */
export function scaled(value: number, decimals: number) {
  const n = Math.round(value * 10 ** decimals)
  if (!Number.isSafeInteger(n) || n / 10 ** decimals !== value)
    throw Error('Value ' + value + ' needs more than ' + decimals + ' decimal places.')
  return BigInt(n)
}

/** Days since 1970-01-01. Zero means that the source states no period. */
export const dayNumber = (iso?: string) =>
  iso ? Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400000) : 0

/** A reading stays valid for this many refresh intervals, so two missed checks are tolerated. */
const tolerated = 3
/** How long a reading stays valid when its owner asks for a check every so many minutes. */
export const maxAgeSeconds = (minutes: number) => minutes * 60 * tolerated
/** How often to check a feed, given how long its readings stay valid. */
export const refreshSeconds = (maxAge: number) => Math.floor(maxAge / tolerated)
/**
 * Whether a feed last checked this many seconds ago is due. The clock wakes the service at
 * the interval itself, and a round spends some seconds reading, so the last check always
 * looks slightly too recent. Without this margin a feed would wait for the round after.
 */
export function isDue(sinceCheck: number, maxAge: number) {
  const every = refreshSeconds(maxAge)
  return sinceCheck >= every - Math.min(60, every / 10)
}
/** The feeds of the service itself are checked every hour. */
export const minimumMaxAge = 3 * 3600

/** How far a field may move between readings, as a share of its first value. */
export const defaultChange = 0.25
/** What publishing one reading costs in network fees, in XLM. On Testnet it went from 0.092 to 0.100 on December 18, 2026. */
export const updateFee = 0.1
/** Network fees of a month of updates, in XLM, for `values` numbers checked every `minutes`. */
export const monthlyFees = (minutes: number, values = 1) =>
  ((30 * 24 * 60) / minutes) * updateFee * values
/**
 * Only presets have reviewed limits. Any other field may move by the share of its first
 * value that its owner chooses. `null` accepts any change, as a price in a sale needs.
 */
export function limitsFor(
  origin: Origin,
  first: number,
  maxChange: number | null = defaultChange,
): Limits {
  if (origin.key !== 'web') {
    const { min, max, maxDelta } = defaultField(origin.key)
    return { min: BigInt(min), max: BigInt(max), maxDelta: BigInt(maxDelta) }
  }
  const value = scaled(first, webDecimals)
  const size = value < 0n ? -value : value
  const share = (size * BigInt(Math.round((maxChange ?? 0) * 100))) / 100n
  return { min: -webBound, max: webBound, maxDelta: share || 2n * webBound }
}

/** A label as a contract symbol: letters, digits and underscores. */
export function symbolOf(label: string, fallback = 'unitless') {
  const symbol = label
    .replaceAll('%', 'percent')
    .replace(/\W+/g, '_')
    .replace(/^_+|_+$/g, '')
  return symbol.slice(0, 32) || fallback
}

/** The public fields of a rule. Their JSON form is what the rule hash commits to. */
export function definition(origin: Origin) {
  if (origin.key !== 'web')
    return {
      source: sources[origin.key].url as string,
      category: origin.key as string,
      unit: units[origin.key],
      decimals: precision(origin.key),
    }
  return {
    source: encodeSource(origin.web),
    category: 'web',
    unit: symbolOf(origin.web.unit),
    decimals: webDecimals,
  }
}

/** Bumped when recipes are read in a way that could change what an owner approved. */
const recipeFormat = 2
/**
 * What the rule hash commits to. `parserSha` identifies the reviewed extraction code of a
 * preset. A recipe needs no code of its own: its source already says what to read.
 */
export function rulePreimage(origin: Origin, parserSha: string) {
  return JSON.stringify(
    origin.key === 'web'
      ? { ...definition(origin), recipe: recipeFormat }
      : { ...definition(origin), parserSha },
  )
}

export function toObservation(reading: Reading, decimals: number) {
  return {
    value: scaled(reading.value, decimals),
    observed_at: BigInt(Math.floor(reading.time / 1000)),
    start_day: dayNumber(reading.start),
    end_day: dayNumber(reading.end),
  }
}
