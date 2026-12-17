import { keys, sample, sources, type Key, type Reading } from './sources'
import { extractField, pathText, snapshot, type ApiField } from './api'
declare const __CORE_WASM__: string

const bytes = Uint8Array.from(atob(__CORE_WASM__), (c) => c.charCodeAt(0))
const core = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as {
  validate: (kind: number, count: number, amount: bigint, previous: bigint) => number
  quote: (
    cents: bigint,
    bps: number,
    source: number,
    order: number,
    day: number,
    first: number,
    last: number,
    age: number,
    limit: number,
    state: number,
  ) => bigint
}
export const offline = location.protocol === 'file:'
export type Origin = { key: Key; api?: never } | { key: 'api'; api: ApiField }
export function meta(f: Origin) {
  if (f.key !== 'api') return sources[f.key]
  return {
    org: new URL(f.api.url).hostname,
    url: f.api.url,
    field: pathText(f.api.path),
    color: '#87d6ff',
    unit: f.api.unit,
    kind: 4,
  }
}
export type Feed = Origin & {
  id: string
  name: string
  interval: number
  paused: boolean
  error?: string
  readings: Reading[]
  points: number[]
}
export type Log = {
  time: number
  title: string
  detail: string
  kind: 'ok' | 'warn' | 'info'
  id: string
}
export type Data = { feeds: Feed[]; logs: Log[]; paid: string[] }
export const storageKey = 'datarelay-studio-v1'
export const reason: Record<number, string> = {
  [-1]: 'The rule matched more than one value. Check the source.',
  [-2]: 'Value outside the allowed range.',
  [-3]: 'The change exceeded the safety limit. Review the source.',
  [-4]: 'This order was already paid. Duplicate payment blocked.',
  [-5]: 'The oracle is paused or unavailable.',
  [-6]: 'Shipment type does not match the selected oracle.',
  [-7]: 'The service date falls outside the published rate period.',
  [-8]: 'The reading is stale. Refresh the oracle and try again.',
  [-9]: 'Enter a base amount between 0.01 and 1,000,000 USDC.',
}
export function validate(key: Key | 'api', reading: Reading, previous?: Reading) {
  const fixed = (n: number) => {
    const scaled = Math.round(n * 1000000)
    if (!Number.isSafeInteger(scaled)) throw Error(reason[-2])
    return BigInt(scaled)
  }
  const v = core.validate(
    key === 'api' ? 4 : sources[key].kind,
    1,
    fixed(reading.value),
    previous ? fixed(previous.value) : -(2n ** 63n),
  )
  if (v) throw Error(reason[v])
}
export async function read(key: Key, useSample = false, previous?: Reading) {
  let r: Reading
  if (useSample) r = sample(key)
  else {
    if (offline) throw Error('Live refresh requires the local server.')
    const res = await fetch('/api/read/' + key, { signal: AbortSignal.timeout(11000) })
    if (!res.headers.get('Content-Type')?.includes('application/json'))
      throw Error('Live source service unavailable. Try the sample.')
    const result = await res.json()
    if (!res.ok) throw Error(result.error || 'Source unavailable.')
    r = result
  }
  validate(key, r, previous)
  return r
}
export async function readApi(api: ApiField, useSample: boolean, previous?: Reading) {
  const r = await extractField(api, await snapshot(api.url, useSample))
  validate('api', r, previous)
  return r
}
export function quote(
  feed: Feed,
  shipment: Key,
  date: string,
  amount: string,
  paid: boolean,
  now: number,
) {
  const r = feed.readings[0]
  const day = (val?: string) => (val ? Math.floor(Date.parse(val + 'T00:00:00Z') / 86400000) : 0)
  const kind = (key: Feed['key']) => (key === 'container' ? 1 : key === 'ltl' ? 2 : 0)
  const cents = /^\d{1,7}([.]\d{1,2})?$/.test(amount)
    ? BigInt(Math.round(Number(amount) * 100))
    : 0n
  const age = Math.floor((now - r.time) / 1000)
  return Number(
    core.quote(
      cents,
      Math.round(r.value * 100),
      kind(feed.key),
      kind(shipment),
      day(date),
      day(r.start),
      day(r.end),
      age,
      feed.interval * 120,
      (paid ? 1 : 0) | (feed.paused || feed.error ? 2 : 0),
    ),
  )
}
export function makeFeed(
  source: Key | ApiField,
  name: string,
  interval: number,
  r: Reading,
  id = crypto.randomUUID().slice(0, 8),
): Feed {
  const origin: Origin = typeof source === 'string' ? { key: source } : { key: 'api', api: source }
  return { id, ...origin, name, interval, paused: false, readings: [r], points: [r.value] }
}
export function event(feed: Feed, title: string, detail: string, kind: Log['kind'] = 'info'): Log {
  return { time: Date.now(), id: feed.id, title, detail: feed.name + ' · ' + detail, kind }
}
export function seed(): Data {
  const feeds = keys.slice(0, 5).map((key, i) => {
    const src = sources[key]
    const f = makeFeed(
      key,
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
