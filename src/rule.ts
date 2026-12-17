import type { ApiField } from './api'
import { sources, type Key, type Reading } from './sources'
import { defaultField, precision, units } from './template'

// What an oracle reads: a reviewed preset or one field of a public JSON API.
export type Origin = { key: Key; api?: never } | { key: 'api'; api: ApiField }
export type Limits = { min: bigint; max: bigint; maxDelta: bigint }

export const apiDecimals = 6
const apiBound = 9_000_000_000n * 10n ** BigInt(apiDecimals)

export const decimalsOf = (key: Origin['key']) => (key === 'api' ? apiDecimals : precision(key))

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

/** The service checks every half hour. Three hours tolerate several missed checks. */
export const minimumMaxAge = 3 * 3600
/** Slower oracles stay valid for two intervals, so they also tolerate a missed check. */
export const maxAgeSeconds = (minutes: number) => Math.max(minutes * 120, minimumMaxAge)

/** An API field has no reviewed limits. Allow a quarter of its first approved value. */
export function limitsFor(origin: Origin, first: number): Limits {
  if (origin.key !== 'api') {
    const { min, max, maxDelta } = defaultField(origin.key)
    return { min: BigInt(min), max: BigInt(max), maxDelta: BigInt(maxDelta) }
  }
  const value = scaled(first, apiDecimals)
  const size = value < 0n ? -value : value
  return { min: -apiBound, max: apiBound, maxDelta: size ? size / 4n : 2n * apiBound }
}

function unitSymbol(label: string) {
  const symbol = label
    .replaceAll('%', 'percent')
    .replace(/\W+/g, '_')
    .replace(/^_+|_+$/g, '')
  return symbol.slice(0, 32) || 'unitless'
}

/** The public fields of a rule. Their JSON form is what the rule hash commits to. */
export function definition(origin: Origin) {
  if (origin.key !== 'api')
    return {
      source: sources[origin.key].url as string,
      category: origin.key as string,
      unit: units[origin.key],
      decimals: precision(origin.key),
    }
  return {
    source: origin.api.url,
    category: 'api',
    unit: unitSymbol(origin.api.unit),
    decimals: apiDecimals,
  }
}

/**
 * `parserSha` identifies the reviewed extraction code of the presets. An API rule
 * needs no code, so it commits to the exact JSON path and type instead.
 */
export function rulePreimage(origin: Origin, parserSha: string) {
  return JSON.stringify(
    origin.key === 'api'
      ? { ...definition(origin), path: origin.api.path, type: origin.api.type }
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
