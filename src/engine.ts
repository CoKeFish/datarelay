import { keys, sample, sources, type Key, type Reading } from './sources'
import { extractField, pathText, snapshot } from './api'
import { dayNumber, decimalsOf, limitsFor, maxAgeSeconds, scaled, type Origin } from './rule'
declare const __CORE_WASM__: string

// The same Rust rules that the Soroban contracts run. See crates/core.
const bytes = Uint8Array.from(atob(__CORE_WASM__), (c) => c.charCodeAt(0))
const core = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as {
  validate: (
    value: bigint,
    previous: bigint,
    first: number,
    min: bigint,
    max: bigint,
    maxDelta: bigint,
  ) => bigint
  quote: (
    base: bigint,
    value: bigint,
    serviceDay: number,
    startDay: number,
    endDay: number,
    observedAt: bigint,
    now: bigint,
    maxAge: bigint,
    flags: number,
  ) => bigint
}
export const offline = location.protocol === 'file:'
export function meta(f: Origin) {
  if (f.key !== 'api') return sources[f.key]
  return {
    org: new URL(f.api.url).hostname,
    url: f.api.url,
    field: pathText(f.api.path),
    color: '#87d6ff',
    unit: f.api.unit,
  }
}
/** Everything about a feed that can change after it is created. */
export type FeedState = {
  id: string
  name: string
  interval: number
  paused: boolean
  error?: string
  readings: Reading[]
  points: number[]
  /** First approved value. It fixes the limits of an API field for good. */
  baseline: number
  chain?: ChainFeed
  chainError?: string
}
export type Feed = Origin & FeedState
/** Where a feed lives on Testnet. Sequences and times are the last ones published. */
export type ChainFeed = {
  registry: string
  owner: string
  id: string
  version: number
  seq: string
  ruleHash: string
  observedAt: number
  tx: string
}
export type Log = {
  time: number
  title: string
  detail: string
  kind: 'ok' | 'warn' | 'info'
  id: string
}
export type Data = { feeds: Feed[]; logs: Log[]; paid: string[] }
export const storageKey = 'datarelay-studio-v2'
/** Keyed by contract error code: below 100 the registry, from 101 the freight consumer. */
export const reason: Record<number, string> = {
  4: 'The oracle is paused on Testnet.',
  6: 'Another reading was published first. Try again.',
  7: 'Testnet already has this reading or it is too old. Refresh it first.',
  9: 'Value outside the allowed range.',
  10: 'The change exceeded the safety limit. Review the source.',
  101: 'This order was already paid. Duplicate payment blocked.',
  102: 'Enter a base amount between 0.01 and 1,000,000.',
  103: 'The order expired before it was settled.',
  104: 'The oracle rule changed after this order was prepared.',
  105: 'Shipment type does not match the selected oracle.',
  106: 'The oracle does not publish a percentage.',
  107: 'The oracle is paused or unavailable.',
  108: 'A newer reading replaced the one in this order. Try again.',
  109: 'The reading is stale. Refresh the oracle and try again.',
  110: 'The service date falls outside the published rate period.',
  111: 'The surcharge is zero or the rate is not a valid percentage.',
  112: 'The surcharge exceeds the spending cap of the order.',
  113: 'The base amount is too large.',
}
export function validate(origin: Origin, value: number, previous?: number, baseline = value) {
  const decimals = decimalsOf(origin.key)
  const { min, max, maxDelta } = limitsFor(origin, baseline)
  const code = core.validate(
    scaled(value, decimals),
    previous === undefined ? 0n : scaled(previous, decimals),
    previous === undefined ? 1 : 0,
    min,
    max,
    maxDelta,
  )
  if (code < 0n) throw Error(reason[Number(-code)])
}
async function readPreset(key: Key, useSample: boolean): Promise<Reading> {
  if (useSample) return sample(key)
  if (offline) throw Error('Live refresh requires the local server.')
  const res = await fetch('/api/read/' + key, { signal: AbortSignal.timeout(11000) })
  if (!res.headers.get('Content-Type')?.includes('application/json'))
    throw Error('Live source service unavailable. Try the sample.')
  const result = await res.json()
  if (!res.ok) throw Error(result.error || 'Source unavailable.')
  return result
}
/** Read a source and refuse values outside its limits or too far from `previous`. */
export async function read(
  origin: Origin,
  useSample: boolean,
  previous?: number,
  baseline?: number,
): Promise<Reading> {
  const r =
    origin.key === 'api'
      ? await extractField(origin.api, await snapshot(origin.api.url, useSample))
      : await readPreset(origin.key, useSample)
  validate(origin, r.value, previous, baseline)
  return r
}

const unitsPerToken = 10_000_000n
/** Parse an amount with up to two decimals into the seven-decimal units of Stellar assets. */
export function tokenUnits(amount: string) {
  if (!/^\d{1,7}([.]\d{1,2})?$/.test(amount)) return 0n
  const units = (BigInt(Math.round(Number(amount) * 100)) * unitsPerToken) / 100n
  return units <= 1_000_000n * unitsPerToken ? units : 0n
}
export const formatUnits = (units: bigint) =>
  (Number(units) / Number(unitsPerToken)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  })

const flag = { paid: 1, wrongCategory: 2, unavailable: 4 }
export type Quote = { amount: bigint; code: 0 } | { amount: 0n; code: number }
export function quote(
  feed: Feed,
  shipment: Key,
  date: string,
  amount: string,
  paid: boolean,
  now: number,
): Quote {
  const r = feed.readings[0]
  const result = core.quote(
    tokenUnits(amount),
    scaled(r.value, decimalsOf(feed.key)),
    dayNumber(date),
    dayNumber(r.start),
    dayNumber(r.end),
    BigInt(Math.floor(r.time / 1000)),
    BigInt(Math.floor(now / 1000)),
    BigInt(maxAgeSeconds(feed.interval)),
    (paid ? flag.paid : 0) |
      (feed.key !== shipment ? flag.wrongCategory : 0) |
      (feed.paused || feed.error ? flag.unavailable : 0),
  )
  return result < 0n ? { amount: 0n, code: Number(-result) } : { amount: result, code: 0 }
}
/** Only live readings with evidence may leave this browser. */
export const canPublish = (feed: Feed) =>
  !feed.error && !feed.paused && !feed.readings[0].sample && Boolean(feed.readings[0].hash)
export const isPublished = (feed: Feed) => feed.chain?.observedAt === feed.readings[0].time

export function makeFeed(
  origin: Origin,
  name: string,
  interval: number,
  r: Reading,
  id = crypto.randomUUID().slice(0, 8),
): Feed {
  return {
    ...origin,
    id,
    name,
    interval,
    paused: false,
    readings: [r],
    points: [r.value],
    baseline: r.value,
  }
}
export function event(feed: Feed, title: string, detail: string, kind: Log['kind'] = 'info'): Log {
  return { time: Date.now(), id: feed.id, title, detail: feed.name + ' · ' + detail, kind }
}
export function seed(): Data {
  const feeds = keys.slice(0, 5).map((key, i) => {
    const src = sources[key]
    const f = makeFeed(
      { key },
      src.name,
      src.interval,
      sample(key, Date.now() - [48, 135, 480, 3600, 719][i] * 1000),
      'a47b0c0' + i,
    )
    f.paused = key === 'diesel'
    // Illustrative history only. Discard it as soon as a publisher reading arrives.
    const shapes = [
      [3, 5, 4, 7, 6, 8, 4, 6, 5, 5, 8, 9, 7, 9, 11, 9, 10, 9, 12, 15, 12, 14, 13, 15, 17],
      [6, 8, 4, 6, 3, 4, 7, 9, 8, 11, 10, 11, 9, 9, 11, 14, 13, 10, 11, 9, 8, 11, 10, 14, 13],
      [7, 5, 4, 6, 4, 5, 9, 8, 13, 15, 11, 14, 11, 7, 9, 6, 7, 4, 3, 6, 5, 2, 3, 2, 5],
      [3, 7, 6, 8, 5, 8, 7, 9, 14, 11, 13, 10, 10, 7, 6, 9, 8, 9, 7, 10, 9, 9, 9, 9, 9],
      [6, 9, 7, 9, 10, 15, 13, 11, 12, 8, 9, 5, 5, 8, 7, 10, 8, 12, 9, 7, 9, 13, 12, 14, 16],
    ][i]
    f.points = shapes.map((v) => src.value * (1 + (v - shapes.at(-1)!) * 0.003))
    return f
  })
  return {
    feeds,
    paid: [],
    logs: feeds
      .map((f) => ({
        ...event(f, f.paused ? 'Oracle paused' : 'Sample loaded', meta(f).org),
        time: f.readings[0].time,
      }))
      .sort((a, b) => b.time - a.time),
  }
}
export function restore(): Data {
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw) return JSON.parse(raw)
  } catch {
    /* Browser storage may be restricted. */
  }
  return seed()
}
