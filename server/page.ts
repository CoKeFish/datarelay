// Finds the numbers of a page or a JSON answer, each with a locator that survives new values.
import { load, type CheerioAPI } from 'cheerio'
import { locatorKey, pathText, Refusal, type Candidate } from '../src/recipe'

const maxValue = 9_000_000_000
const maxLabel = 80
const maxDepth = 12
/** Enough for any real page. It bounds the work a hostile one can cause. */
const maxFound = 20_000
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/** A plain decimal that the registry can store exactly: six places at most. */
function numeric(x: unknown) {
  const isDecimal =
    typeof x === 'string' && x.length <= 60 && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(x)
  if (typeof x !== 'number' && !isDecimal) return
  const value = Number(x)
  const exact = Number.isFinite(value) && Number(value.toFixed(6)) === value
  return exact && Math.abs(value) <= maxValue ? value : undefined
}

const digits = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`
const symbols: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY' }
const written = new RegExp(String.raw`^[-−+]?[$€£¥]?\s?${digits}\s?%?$`)
/** Read "62.3%", "$5.015" or "1,234.5". A comma only separates thousands. */
function writtenNumber(text: string) {
  const trimmed = text.trim()
  if (!written.test(trimmed)) return
  return numeric(trimmed.replace(/[$€£¥%,+\s]/g, '').replace('−', '-'))
}
function unitOf(text: string) {
  if (text.includes('%')) return '%'
  return symbols[/[$€£¥]/.exec(text)?.[0] ?? ''] ?? ''
}
/** How many times a key was seen before, so repeated labels stay distinct. */
function nth(seen: Map<string, number>, key: string) {
  const count = seen.get(key) ?? 0
  seen.set(key, count + 1)
  return count
}

function fromJson(body: unknown) {
  const found: Candidate[] = []
  function visit(x: unknown, path: string[]) {
    if (path.length > maxDepth || found.length >= maxFound) return
    const value = numeric(x)
    if (value !== undefined) {
      const label = pathText(path)
      const evidence = label + ' = ' + JSON.stringify(x)
      found.push({ locator: { kind: 'json', path }, label, value, evidence, unit: '' })
    } else if (x && typeof x === 'object') {
      for (const [key, child] of Object.entries(x))
        if (key.length <= maxLabel) visit(child, [...path, key])
    }
  }
  visit(body, [])
  return found
}

function fromTables($: CheerioAPI) {
  const found: Candidate[] = []
  const tables = new Map<string, number>()
  $('table').each((_, element) => {
    const table = $(element)
    // A table that only arranges other tables has no data of its own.
    if (table.find('table').length || found.length >= maxFound) return
    const name = clean(table.children('caption').text()).slice(0, maxLabel)
    const tableNth = nth(tables, name)
    // A heading that spans columns names each of them.
    const header = table
      .find('thead tr')
      .last()
      .children()
      .toArray()
      .flatMap((cell) => Array(Number($(cell).attr('colspan')) || 1).fill(clean($(cell).text())))
    const rows = new Map<string, number>()
    table.find('tr').each((_, tr) => {
      const cells = $(tr).children('th,td').toArray()
      const texts = cells.map((cell) => clean($(cell).text()))
      if (texts.length < 2) return
      // A row is known by its first cell, unless that cell is a number that will change.
      const row = writtenNumber(texts[0]) === undefined ? texts[0].slice(0, maxLabel) : ''
      const rowNth = nth(rows, row)
      texts.forEach((text, column) => {
        const value = writtenNumber(text)
        if (value === undefined) return
        const parts = [
          row || 'Row ' + (rowNth + 1),
          header[column] || 'column ' + (column + 1),
          name,
        ]
        const label = parts.filter(Boolean).join(' · ')
        found.push({
          locator: { kind: 'table', table: name, tableNth, row, rowNth, column },
          label,
          value,
          evidence: label + ' = ' + text,
          unit: unitOf(text),
        })
      })
    })
  })
  return found
}

// Not part of a date, a time, a range, a version or a word.
const token = new RegExp(String.raw`(?<![\w.,/:-])[-−]?[$€£¥]?${digits}(?![\w/:-]|[.,]\d)`, 'g')
const letters = /\p{L}.*\p{L}.*\p{L}/u
function fromText($: CheerioAPI) {
  $('script,style,noscript,template,svg,table,select,head').remove()
  // A space at every element edge keeps the order of the page and never joins two numbers.
  $('body *').prepend(' ').append(' ')
  const text = clean($('body').text())
  const found: Candidate[] = []
  const seen = new Map<string, number>()
  for (const match of text.matchAll(token)) {
    const value = writtenNumber(match[0])
    if (value === undefined || found.length >= maxFound) continue
    const end = match.index + match[0].length
    // The words up to the nearest other number. Digits around it would change too.
    const before = clean(
      text.slice(Math.max(0, match.index - 200), match.index).replace(/^.*\d/, ''),
    )
    const tail = text
      .slice(end, end + 200)
      .replace(/\d.*$/, '')
      .slice(0, 30)
    const locator = { kind: 'text', before: before.slice(-maxLabel), after: clean(tail) } as const
    if (!letters.test(locator.before)) continue
    nth(seen, locatorKey(locator))
    found.push({
      locator,
      label: `${locator.before} … ${locator.after}`.trim(),
      value,
      evidence: clean(`${locator.before} ${match[0]}${tail}`),
      unit: unitOf(match[0] + locator.after.slice(0, 2)),
    })
  }
  // Two numbers with the same words around them cannot be told apart later.
  return found.filter((candidate) => seen.get(locatorKey(candidate.locator)) === 1)
}

function parseJson(raw: string, contentType: string) {
  if (!/json/i.test(contentType) && !/^\s*[[{]/.test(raw)) return
  try {
    return { body: JSON.parse(raw) as unknown }
  } catch {
    return
  }
}
/** Every number that can be found again later, in the order of the page. */
export function findNumbers(raw: string, contentType: string) {
  const json = parseJson(raw, contentType)
  if (json) return { title: '', candidates: fromJson(json.body) }
  const $ = load(raw)
  const title = clean($('title').first().text()).slice(0, maxLabel)
  // Tables first: reading the text removes them from the document.
  return { title, candidates: [...fromTables($), ...fromText($)] }
}
/**
 * Read the number that a locator points at. Listing and reading share one path, so a
 * number offered to the owner is always found the same way afterwards.
 */
export function pick(raw: string, contentType: string, locator: Candidate['locator']) {
  const key = locatorKey(locator)
  const found = findNumbers(raw, contentType).candidates.filter(
    (candidate) => locatorKey(candidate.locator) === key,
  )
  if (found.length !== 1)
    throw new Refusal('Source format changed or ambiguous. Reading withheld.', 'changed')
  return found[0]
}
