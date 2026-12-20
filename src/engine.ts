import { keys, sample, sources, type Key, type Reading } from './sources'
import { locatorText, Refusal, type RefusalReason } from './recipe'
import { reason } from './reasons'
import {
  dayNumber,
  decimalsOf,
  definition,
  limitsFor,
  maxAgeSeconds,
  scaled,
  type Confirmed,
  type Origin,
} from './rule'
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
  if (f.key !== 'web') return sources[f.key]
  return {
    org: new URL(f.web.url).hostname,
    url: f.web.url,
    field: f.web.tableLabel || locatorText(f.web.locator),
    color: '#1474a3',
    unit: f.web.unit,
  }
}
/** Everything about a feed that can change after it is created. */
export type FeedState = {
  id: string
  name: string
  interval: number
  paused: boolean
  error?: string
  /** Why the last reading failed, when the server could tell. */
  problem?: RefusalReason
  readings: Reading[]
  points: number[]
  /** First approved value. It fixes the limits of a field without a preset for good. */
  baseline: number
  /** Largest move between readings, as a share of the first value. `null` accepts any. */
  maxChange?: number | null
  /** Set on every member of a composite oracle. */
  group?: { id: string; name: string }
  /** The passkey wallet that will own it. Without one, the service owns a public oracle. */
  ownedBy?: string
  /** Asked for to be used at once: the reading in force is enough. */
  inForce?: boolean
  chain?: ChainState
  chainError?: string
}
export type Feed = Origin & FeedState
/** Where a feed lives on Testnet. Sequences and times are the last ones published. */
export type ChainState = {
  registry: string
  owner: string
  /** The DataRelay service, or the owner when this page publishes by itself. */
  publisher: string
  /** A public oracle: the service owns it, keeps it updated and nobody else can change it. */
  public?: boolean
  /** The composite oracle on Testnet that this feed belongs to. */
  group?: string
  id: string
  version: number
  seq: string
  ruleHash: string
  observedAt: number
  /** Creating this feed found an existing ID. A null result means get_latest was empty. */
  reused?: boolean
  /** The existing oracle took the reading of this request, in the transaction of `tx`. */
  renewed?: boolean
  confirmed?: Confirmed | null
  /** An equal reading was checked locally without moving the on-chain timestamp. */
  checkedAt?: number
  /** Older workspaces predate the longer validity of fast feeds. */
  maxAge?: number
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
export const storageKey = 'datarelay-studio-v5'
/** What a new reading is compared with. */
export type Check = { previous?: number; baseline?: number; maxChange?: number | null }
export function validate(origin: Origin, value: number, check: Check = {}) {
  const { previous, baseline = value, maxChange } = check
  const decimals = decimalsOf(origin.key)
  const { min, max, maxDelta } = limitsFor(origin, baseline, maxChange)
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
/** Ask the DataRelay server. Its refusals are written for people. */
export type ServiceInfo = {
  feePerReading?: number
  feeUpdatedAt?: number
  address?: string | null
  agent?: boolean
  browser?: boolean
  /** The server registers public oracles for visitors, so they need no account. */
  creates?: boolean
  /** The server pays the fees of passkey wallets, so a person can own oracles. */
  wallets?: boolean
  /** The server takes deposits that pay for the updates of an oracle. */
  deposits?: boolean
}
let info: Promise<ServiceInfo> | undefined
/** Refresh when opening the fee estimate. Other views can reuse the capabilities. */
export function serviceInfo(refresh = false) {
  if (refresh) info = undefined
  info ??= fromServer<ServiceInfo>('service').catch(() => {
    info = undefined
    return {}
  })
  return info
}
/**
 * Call the DataRelay server. A lost connection, a wait that ran out and an answer that is
 * not its own come back in our words: a browser words them for programmers.
 */
export async function callServer(path: string, wait: number, init?: RequestInit) {
  const res = await fetch('/api/' + path, { ...init, signal: AbortSignal.timeout(wait) }).catch(
    (error: unknown) => {
      const late = error instanceof DOMException && error.name === 'TimeoutError'
      throw Error(late ? 'DataRelay took too long to answer.' : 'Could not reach DataRelay.')
    },
  )
  if (!res.headers.get('Content-Type')?.includes('application/json'))
    throw Error('DataRelay is not answering right now.')
  return res
}
export async function fromServer<T>(path: string, wait = 15000): Promise<T> {
  if (offline) throw Error('Live refresh requires the local server.')
  const res = await callServer(path, wait)
  const result = await res.json()
  if (!res.ok) throw new Refusal(result.error || 'Source unavailable.', result.reason)
  return result
}
function readLive(origin: Origin) {
  if (origin.key !== 'web') return fromServer<Reading>('read/' + origin.key)
  return fromServer<Reading>(
    'read?source=' + encodeURIComponent(definition(origin).source),
    origin.web.check ? 22_000 : undefined,
  )
}
/** Read a source and refuse values outside its limits or too far from the last one. */
export async function read(origin: Origin, useSample: boolean, check?: Check): Promise<Reading> {
  const r = useSample && origin.key !== 'web' ? sample(origin.key) : await readLive(origin)
  validate(origin, r.value, check)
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

/** The newest reading whose period includes the date. Sources announce periods early. */
const covers = (r: Confirmed, date: string) => r.start && r.end && r.start <= date && date <= r.end
export const readingFor = (feed: Feed, date: string) => feed.readings.find((r) => covers(r, date))

/** Prefer the contract rate for its period. Keep the source excerpt separate. */
export function rateFor(feed: Feed, date: string) {
  const confirmed = feed.chain?.confirmed
  if (confirmed && covers(confirmed, date)) return confirmed
  return readingFor(feed, date) ?? confirmed ?? feed.readings[0]
}

const recentReadings = 30
const keptPeriods = 12
/** Add a reading without losing the last one of each recent service period. */
export function withReading(r: Reading, readings: Reading[]) {
  const periods = new Set<string>()
  return [r, ...readings].filter((item, i) => {
    const isNewPeriod = item.start !== undefined && !periods.has(item.start)
    if (item.start) periods.add(item.start)
    return i < recentReadings || (isNewPeriod && periods.size <= keptPeriods)
  })
}

export const feedMaxAge = (feed: Feed) =>
  feed.chain ? (feed.chain.maxAge ?? feed.interval * 180) : maxAgeSeconds(feed.interval)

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
  // Like the contract: the freshness of the feed, with the rate of the service day.
  if (feed.chain?.confirmed === null) return { amount: 0n, code: 107 }
  const latest = feed.readings[0]
  const r = rateFor(feed, date)
  const result = core.quote(
    tokenUnits(amount),
    scaled(r.value, decimalsOf(feed.key)),
    dayNumber(date),
    dayNumber(r.start),
    dayNumber(r.end),
    BigInt(Math.floor((feed.chain?.observedAt ?? latest.time) / 1000)),
    BigInt(Math.floor(now / 1000)),
    BigInt(feedMaxAge(feed)),
    (paid ? flag.paid : 0) |
      (feed.key !== shipment ? flag.wrongCategory : 0) |
      (feed.paused || feed.error ? flag.unavailable : 0),
  )
  return result < 0n ? { amount: 0n, code: Number(-result) } : { amount: result, code: 0 }
}
/** Only live readings with evidence may leave this browser. */
export const canPublish = (feed: Feed) =>
  !feed.error && !feed.paused && !feed.readings[0].sample && Boolean(feed.readings[0].hash)
export const onChain = (feed: Feed) => Boolean(feed.chain && feed.chain.seq !== '0')
/** The DataRelay service updates this feed, whether or not a page is open. */
export function isManaged(feed: Feed) {
  const { chain } = feed
  if (!chain) return false
  if (chain.reused) return true
  return onChain(feed) && (Boolean(chain.public) || chain.publisher !== chain.owner)
}
/** The service follows its own schedule. Any other feed depends on this page. */
export const isPublished = (feed: Feed) =>
  onChain(feed) &&
  feed.chain?.confirmed !== null &&
  (isManaged(feed) ||
    feed.chain?.checkedAt === feed.readings[0].time ||
    (Boolean(feed.chain?.tx) && feed.chain?.observedAt === feed.readings[0].time))

export function makeFeed(
  origin: Origin,
  name: string,
  interval: number,
  r: Reading,
  extra: Pick<FeedState, 'maxChange' | 'group' | 'ownedBy' | 'inForce'> = {},
  id = crypto.randomUUID().slice(0, 8),
): Feed {
  return {
    ...origin,
    ...extra,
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
  if (!offline) return { feeds: [], logs: [], paid: [] }
  const feeds = keys.slice(0, 5).map((key, i) => {
    const src = sources[key]
    const f = makeFeed(
      { key },
      src.name,
      src.interval,
      sample(key, Date.now() - [48, 135, 480, 3600, 719][i] * 1000),
      {},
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
    if (raw) {
      const data: Data = JSON.parse(raw)
      if (offline) return data
      // Retire only untouched starter samples. Keep previous user drafts and live upgrades.
      const examples = new Set(
        data.feeds
          .filter((f) => /^a47b0c0[0-4]$/.test(f.id) && f.readings[0].sample && !f.chain)
          .map((f) => f.id),
      )
      return {
        ...data,
        feeds: data.feeds.filter((f) => !examples.has(f.id)),
        logs: data.logs.filter((entry) => !examples.has(entry.id)),
      }
    }
  } catch {
    /* Browser storage may be restricted. */
  }
  return seed()
}
