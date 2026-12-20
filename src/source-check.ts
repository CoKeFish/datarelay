import { dayNumber, definition, scaled, type Origin } from './rule'
import { isFreight, sources, type FreightKey } from './sources'
import type { ChainFeed, Observation } from './chain'
import type { ChainState } from './engine'

// Only these fixed public URLs are fetched from the visitor's browser.
export type CheckKey = FreightKey | 'xlm' | 'temp'
export const supportsCheck = (key: Origin['key']): key is CheckKey =>
  isFreight(key) || key === 'xlm' || key === 'temp'

export type SourceValue = { value: number; start?: string; end?: string }

function isoDate(us: string) {
  const [month, day, year] = us.split('/')
  const iso = [
    year.length === 2 ? '20' + year : year,
    month.padStart(2, '0'),
    day.padStart(2, '0'),
  ].join('-')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || new Date(iso).toISOString().slice(0, 10) !== iso)
    throw Error('Invalid date')
  return iso
}

/** Parse visible carrier text separately from the publisher. Never insert source HTML into the UI. */
export function carrierRate(key: FreightKey, input: string): SourceValue {
  const text = input.replace(/\s+/g, ' ')
  const rows =
    key === 'container'
      ? /\bCONTAINER SHIPMENTS:\s*Effective \w+ (\d{1,2}\/\d{1,2}\/\d{2,4}) to \w+ (\d{1,2}\/\d{1,2}\/\d{2,4}) the container fuel will be as follows:\s*(\d+(?:\.\d{1,2})?)\s*%.{0,100}?ODFL 705 TARIFF ONLY\b/gi
      : /\bQUOTE FROM \w+ (\d{1,2}\/\d{1,2}\/\d{2,4}) TO \w+ (\d{1,2}\/\d{1,2}\/\d{2,4}) LTL SHIPMENTS:\s*(\d+(?:\.\d{1,2})?)\s*%/gi
  const matches = [...text.matchAll(rows)]
  if (matches.length !== 1) throw Error('Expected one rate')
  const [, from, to, percent] = matches[0]
  const start = isoDate(from)
  const end = isoDate(to)
  if (end < start) throw Error('Invalid period')
  return { value: Number(percent), start, end }
}

export async function directReading(key: CheckKey, request = fetch): Promise<SourceValue> {
  const res = await request(sources[key].url, {
    mode: 'cors',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw Error('Source unavailable')
  if (isFreight(key)) {
    const template = document.createElement('template')
    template.innerHTML = await res.text()
    template.content.querySelectorAll('style,script,noscript').forEach((el) => el.remove())
    return carrierRate(key, template.content.textContent ?? '')
  }
  const json = await res.json()
  if (
    key === 'temp' &&
    json.current_units?.temperature_2m === '°C' &&
    Number.isFinite(json.current?.temperature_2m)
  )
    return { value: json.current.temperature_2m }
  const data = json.data
  if (
    key === 'xlm' &&
    data?.base === 'XLM' &&
    data.currency === 'USD' &&
    typeof data.amount === 'string' &&
    /^\d+(\.\d+)?$/.test(data.amount) &&
    Number.isFinite(Number(data.amount))
  )
    return { value: Number(data.amount) }
  throw Error('Unexpected source')
}

/** Reject a changed rule before comparing a site with its apparent oracle. */
export function checkRule(
  key: CheckKey,
  chain: ChainState,
  feed: ChainFeed,
  hash: string,
  reading: Observation | undefined,
  date?: string,
) {
  const expected = definition({ key })
  const { rule } = feed
  if (
    !reading ||
    feed.paused ||
    feed.version !== chain.version ||
    reading.version !== chain.version ||
    reading.feed_id !== BigInt(chain.id) ||
    reading.seq > feed.seq ||
    (date
      ? !(reading.start_day <= dayNumber(date) && dayNumber(date) <= reading.end_day)
      : reading.seq !== feed.seq) ||
    hash !== chain.ruleHash ||
    rule.source !== expected.source ||
    rule.category !== key ||
    rule.decimals !== expected.decimals ||
    rule.unit !== expected.unit
  )
    throw Error('No matching reading')
  return reading
}

export function compareRate(key: CheckKey, source: SourceValue, reading: Observation) {
  const decimals = definition({ key }).decimals
  if (dayNumber(source.start) !== reading.start_day || dayNumber(source.end) !== reading.end_day)
    return 'period'
  return scaled(source.value, decimals) === reading.value ? 'match' : 'different'
}
