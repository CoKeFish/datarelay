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

// The registry stores only max_age. Keep the old interval encoding for existing rules.
// Fast feeds now allow an hourly confirmation plus two checks to recover from a failure.
const fast = [
  { minutes: 5, maxAge: 70 * 60 },
  { minutes: 15, maxAge: 90 * 60 },
]
export const maxAgeSeconds = (minutes: number) =>
  fast.find((row) => row.minutes === minutes)?.maxAge ?? minutes * 180
export const refreshSeconds = (maxAge: number) => {
  const interval = fast.find((row) => row.maxAge === maxAge)
  return interval ? interval.minutes * 60 : Math.max(1, Math.floor(maxAge / 3))
}
/** Older rules have room for a confirmation every two checks before expiry. */
export const heartbeatSeconds = (maxAge: number) =>
  fast.some((row) => row.maxAge === maxAge) ? 3600 : Math.min(maxAge, 2 * refreshSeconds(maxAge))

// Leave a small margin for time spent fetching the page after the scheduler woke up.
export function isDue(sinceCheck: number, maxAge: number) {
  const every = refreshSeconds(maxAge)
  return sinceCheck >= every - Math.min(60, every / 10)
}

type Snapshot = ReturnType<typeof toObservation> & { version: number }

/** Compare contract units and effective dates, ignoring cosmetic changes to the evidence. */
export function needsPublication(previous: Snapshot | undefined, next: Snapshot, maxAge: number) {
  if (!previous || previous.version !== next.version) return true
  if (next.observed_at <= previous.observed_at) throw Error('The source has no newer observation.')
  return (
    next.value !== previous.value ||
    next.start_day !== previous.start_day ||
    next.end_day !== previous.end_day ||
    next.observed_at - previous.observed_at >= BigInt(heartbeatSeconds(maxAge))
  )
}

/** The feeds of the service itself are checked every hour. */
export const minimumMaxAge = 3 * 3600

/** How far a field may move between readings, as a share of its first value. */
export const defaultChange = 0.25
/**
 * What publishing one reading costs in network fees, in XLM. It follows the rate of
 * Testnet: 0.092 on December 17, 2026, 0.100 on the 18th and 0.112 on the 20th, for the
 * same transaction. Used when the service has no recent observations.
 */
export const updateFee = 0.112
/** Estimated fees in XLM if every scheduled check publishes for 30 days. */
export const monthlyFees = (minutes: number, values = 1, fee = updateFee) =>
  ((30 * 24 * 60) / minutes) * fee * values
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
  // A limit below one millionth permits only identical readings. Only null opts out.
  const maxDelta =
    maxChange === null ? 2n * webBound : (size * BigInt(Math.round(maxChange * 100))) / 100n
  return { min: -webBound, max: webBound, maxDelta }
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

/** A contract value has its own effective dates. The web excerpt belongs to the live read. */
export type Confirmed = Pick<Reading, 'value' | 'start' | 'end'>
export function confirmedValue(r: ReturnType<typeof toObservation>, decimals: number): Confirmed {
  const date = (day: number) =>
    day ? new Date(day * 86400000).toISOString().slice(0, 10) : undefined
  return { value: Number(r.value) / 10 ** decimals, start: date(r.start_day), end: date(r.end_day) }
}
