import { load } from 'cheerio'
import { createHash } from 'node:crypto'
import { type Key, type Reading, sources } from '../src/sources'

function requireFormat(ok: unknown): asserts ok {
  if (!ok) throw Error('Source format changed or ambiguous. Reading withheld.')
}
function usDate(input: string) {
  const [m, d, y] = input.split('/')
  const result = (y.length === 2 ? '20' : '') + y + '-' + m + '-' + d
  requireFormat(new Date(result).toISOString().slice(0, 10) === result)
  return result
}
export function parse(key: Key, raw: string): Reading {
  let value: number,
    evidence: string,
    start: string | undefined,
    end: string | undefined,
    sourceDate: string | undefined
  if (key === 'container' || key === 'ltl') {
    const $ = load(raw)
    $('style,script,noscript').remove()
    const clean = $('body').text().replace(/\s+/g, ' ')
    const pattern =
      key === 'container'
        ? /CONTAINER SHIPMENTS:\s*Effective \w+ ([\d/]+) to \w+ ([\d/]+) the container fuel will be as follows:\s*([\d.]+)%.{0,80}?ODFL 705 TARIFF ONLY/gi
        : /QUOTE FROM \w+ ([\d/]+) TO \w+ ([\d/]+) LTL SHIPMENTS:\s*([\d.]+)%/gi
    const matches = [...clean.matchAll(pattern)]
    requireFormat(matches.length === 1)
    const [text, a, b, num] = matches[0]
    start = usDate(a)
    end = usDate(b)
    requireFormat(start <= end && /^\d+(\.\d{1,2})?$/.test(num))
    value = Number(num)
    evidence = text
  } else if (key === 'diesel' || key === 'gas') {
    const $ = load(raw)
    const caption =
      key === 'diesel' ? 'U.S. On-Highway Diesel Fuel Prices*' : 'U.S. Regular Gasoline Prices*'
    const table = $('caption')
      .filter((_, el) =>
        $(el)
          .text()
          .trim()
          .startsWith(caption + '(dollars per gallon)'),
      )
      .parent()
    const row = table
      .find('tbody tr')
      .filter((_, el) => $(el).children('td').first().text().trim() === 'U.S.')
    const cols = table
      .find('thead tr')
      .last()
      .children('th')
      .toArray()
      .map((el) => $(el).text().trim())
    const dates = cols.filter((v) => /^\d\d\/\d\d\/\d\d$/.test(v))
    requireFormat(
      table.length === 1 &&
        row.length === 1 &&
        dates.length > 0 &&
        new Set(dates).size === dates.length,
    )
    const date = dates.map(usDate).sort().at(-1)!
    const index = cols.indexOf(dates.find((v) => usDate(v) === date)!)
    const num = row.children('td').eq(index).text().trim()
    requireFormat(/^\d+\.\d{3}$/.test(num))
    sourceDate = date
    value = Number(num)
    evidence = [caption, 'U.S.', date, num + ' USD per gallon'].join(' · ')
  } else if (key === 'xlm') {
    const { data } = JSON.parse(raw)
    requireFormat(
      data.base === 'XLM' && data.currency === 'USD' && /^\d+(\.\d+)?$/.test(data.amount),
    )
    value = Number(data.amount)
    evidence = JSON.stringify(data)
  } else if (key === 'eur') {
    const $ = load(raw, { xml: true })
    const row = $('Cube[currency="USD"]')
    sourceDate = row.parent().attr('time')
    requireFormat(row.length === 1 && sourceDate && row.attr('rate'))
    value = Number(row.attr('rate'))
    evidence = sourceDate + ' · ' + $.xml(row)
  } else {
    const { current, current_units } = JSON.parse(raw)
    requireFormat(
      current_units.temperature_2m === '°C' && typeof current.temperature_2m === 'number',
    )
    value = current.temperature_2m
    sourceDate = current.time.slice(0, 10)
    evidence = JSON.stringify(current)
  }
  requireFormat(Number.isFinite(value))
  const hash = createHash('sha256').update(evidence).digest('hex')
  return { value, evidence, start, end, sourceDate, time: Date.now(), sample: false, hash }
}
const cache = new Map<string, { time: number; data: Promise<string> }>()
async function read(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8500), redirect: 'error' })
  if (!response.ok || !response.body) throw Error('Source unavailable')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 2_000_000) throw Error('Response too large')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf8')
}
export async function extract(key: Key) {
  const url = sources[key].url
  let entry = cache.get(url)
  if (!entry || Date.now() - entry.time > 15000) {
    entry = { time: Date.now(), data: read(url) }
    cache.set(url, entry)
  }
  return { ...parse(key, await entry.data), time: entry.time }
}
