// Finds the numbers of a page or a JSON answer, each with a locator that survives new values.
import { load, type CheerioAPI } from 'cheerio'
import {
  divided,
  locatorKey,
  parseRowStep,
  pathText,
  Refusal,
  rowStep,
  type Candidate,
  type OfferMetric,
  type Reader,
  type Recipe,
  maxLabel,
} from '../src/recipe'

type Decimal = Reader['decimal']
const maxValue = 9_000_000_000
const maxDepth = 12
/** Enough for any real page. It bounds the work a hostile one can cause. */
const maxFound = 20_000
/** The start of the page, for an agent that must understand what the numbers mean. */
const contextLength = 1500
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

/** The decimal mark that people of this language write, taken from the page itself. */
function decimalOf(language = ''): Decimal {
  try {
    const parts = new Intl.NumberFormat(language || 'en').formatToParts(1.5)
    return parts.some((part) => part.type === 'decimal' && part.value === ',') ? ',' : '.'
  } catch {
    return '.'
  }
}
const digits = String.raw`(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`
const symbols: Record<string, string> = { '€': 'EUR', '£': 'GBP', '¥': 'JPY' }
const written = new RegExp(String.raw`^[-−+]?[$€£¥]?\s?${digits}\s?%?$`)
const threes = (parts: string[]) =>
  parts.every((part, i) => (i ? part.length === 3 : part.length <= 3 && part.length > 0))

/**
 * Read "62.3%", "$1,234.50", "1.234,50" or "2.899.900". Only one case depends on the
 * page: a single mark before three digits, as in "89.900", follows its decimal mark.
 */
function writtenNumber(text: string, decimal: Decimal) {
  const trimmed = text.trim()
  if (!written.test(trimmed)) return
  const body = trimmed.replace(/[^\d.,]/g, '')
  const marks = body.replace(/\d/g, '')
  const last = marks.at(-1) ?? ''
  const [head, tail = ''] = body.split(last || ' ')
  const couldGroup = tail.length === 3 && head.length <= 3 && head !== '0'
  const isPoint =
    new Set(marks).size === 2 || (marks.length === 1 && !(couldGroup && last !== decimal))
  const cut = isPoint ? body.lastIndexOf(last) : body.length
  const whole = body.slice(0, cut).split(/[.,]/)
  if (whole.length > 1 && !threes(whole)) return
  const sign = /^[-−]/.test(trimmed) ? '-' : ''
  return numeric(sign + whole.join('') + (isPoint ? '.' + body.slice(cut + 1) : ''))
}
function unitOf(text: string, decimal: Decimal) {
  if (text.includes('%')) return '%'
  // A dollar sign names many currencies. Only guess where it usually means one.
  if (text.includes('$')) return decimal === '.' ? 'USD' : ''
  return symbols[/[€£¥]/.exec(text)?.[0] ?? ''] ?? ''
}
/** How many times a key was seen before, so repeated labels stay distinct. */
function nth(seen: Map<string, number>, key: string) {
  const count = seen.get(key) ?? 0
  seen.set(key, count + 1)
  return count
}

type Row = Record<string, unknown>
const isRow = (x: unknown): x is Row => Boolean(x) && typeof x === 'object' && !Array.isArray(x)
/** Names that usually identify a row. Any of them is tried before the other keys. */
const naming = ['id', 'symbol', 'code', 'ticker', 'key', 'slug', 'name']
/** A value that can name a row: a word, never a number or a date, which change. */
function rowName(x: unknown, named: boolean) {
  if (named && Number.isSafeInteger(x)) return String(x)
  if (typeof x !== 'string' || !x || x.length > maxLabel) return
  return named || (numeric(x) === undefined && !/^\d{4}-\d\d/.test(x)) ? x : undefined
}
/**
 * The key whose values tell the rows of a list apart. With it a row is found by what it
 * is, not by where it is, so a list that changes order still gives the same row.
 */
function rowKey(rows: unknown[]) {
  if (rows.length < 2 || !rows.every(isRow)) return
  const keys = Object.keys(rows[0]).filter((key) => key.length <= maxLabel && !key.includes('='))
  const ordered = [...naming.filter((key) => keys.includes(key)), ...keys]
  return ordered.find((key) => {
    const names = rows.map((row) => rowName(row[key], naming.includes(key)))
    return names.every((name) => name !== undefined) && new Set(names).size === rows.length
  })
}
function jsonCandidate(path: string[], x: unknown): Candidate | undefined {
  const value = numeric(x)
  if (value === undefined) return
  const label = pathText(path)
  const evidence = label + ' = ' + JSON.stringify(x)
  return { locator: { kind: 'json', path }, label, value, evidence, unit: '' }
}
function fromJson(body: unknown) {
  const found: Candidate[] = []
  function visit(x: unknown, path: string[]) {
    if (path.length > maxDepth || found.length >= maxFound) return
    const candidate = jsonCandidate(path, x)
    if (candidate) found.push(candidate)
    else if (Array.isArray(x)) {
      const key = rowKey(x)
      x.forEach((child, i) =>
        visit(child, [...path, key ? rowStep(key, String(child[key])) : String(i)]),
      )
    } else if (isRow(x)) {
      for (const [key, child] of Object.entries(x))
        if (key.length <= maxLabel) visit(child, [...path, key])
    }
  }
  visit(body, [])
  return found
}
/** Follow a path. In a list, a step is a position or names exactly one row. */
function jsonAt(body: unknown, path: string[]) {
  let node = body
  for (const step of path) {
    if (Array.isArray(node)) {
      const row = parseRowStep(step)
      const rows = row ? node.filter((x) => isRow(x) && String(x[row.key]) === row.value) : []
      if (row ? rows.length !== 1 : !/^\d+$/.test(step)) return
      node = row ? rows[0] : node[Number(step)]
    } else if (isRow(node) && Object.hasOwn(node, step)) node = node[step]
    else return
  }
  return jsonCandidate(path, node)
}

function fromTables($: CheerioAPI, decimal: Decimal) {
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
      const labelled = writtenNumber(texts[0], decimal) === undefined
      const row = labelled ? texts[0].slice(0, maxLabel) : ''
      const rowNth = nth(rows, row)
      texts.forEach((text, column) => {
        const value = writtenNumber(text, decimal)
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
          unit: unitOf(text, decimal),
          spot: { before: column ? texts[column - 1].slice(-60) : '', text },
        })
      })
    })
  })
  return found
}

/** Store prices can use a different locale than the surrounding text. The package
 * ID survives sales, changes of display language and reordered editions. */
function fromOffers($: CheerioAPI) {
  const currency = $('meta[itemprop="priceCurrency"]').first().attr('content') ?? ''
  if (!/^[A-Z]{3}$/.test(currency)) return []
  const offers: Candidate[] = []
  $('.game_area_purchase_game').each((_, element) => {
    const root = $(element)
    const packageId = root.find('input[name="subid"]').first().attr('value') ?? ''
    if (!/^\d{1,15}$/.test(packageId)) return
    const action = root.find('.game_purchase_action [data-price-final]')
    if (action.length !== 1) return
    const cents = action.attr('data-price-final') ?? ''
    if (!/^\d+$/.test(cents)) return
    const price = numeric(Number(cents) / 100)
    if (price === undefined) return
    const name = clean(root.find('h1,h2').first().text())
      .replace(/^(buy|comprar)\s+/i, '')
      .slice(0, 120)
    if (!name) return
    const displayed = clean(action.find('.discount_final_price').first().text() || action.text())
    const amount = (text: string, mark: Decimal) =>
      writtenNumber(text.replace(/[^\d.,]/g, ''), mark)
    // Accept a price only if the machine amount agrees with the visible amount.
    const formats = (['.', ','] as const).filter((mark) => amount(displayed, mark) === price)
    if (!formats.length) return
    const add = (metric: OfferMetric, value: number, text: string) => {
      const unit = metric === 'discount' ? '%' : currency
      offers.push({
        locator: { kind: 'offer', packageId, currency, metric },
        label: name + ' · ' + metric,
        value,
        unit,
        evidence: name + ' · #' + packageId + ' · ' + metric + ' = ' + text + ' (' + currency + ')',
      })
    }
    add('price', price, displayed)
    const originalText = clean(action.find('.discount_original_price').first().text())
    const originals = new Set(
      formats
        .map((mark) => amount(originalText, mark))
        .filter((v): v is number => v !== undefined && v >= price),
    )
    if (originals.size === 1) add('original', [...originals][0], originalText)
    const discount = action.attr('data-discount') ?? ''
    if (/^\d{1,3}$/.test(discount) && Number(discount) <= 100)
      add('discount', Number(discount), discount + '%')
  })
  return offers
}

/** A box that holds a number on display has little else: a label, a sign, a change. */
const aloneWithin = 60
/** An invisible character put before a number that is the whole text of its element. */
const mark = '\u2063'
/** Take the marks out and keep where each marked number starts. The text is as if they never were there. */
function unmarked(marked: string) {
  const alone = new Set<number>()
  let text = ''
  marked.split(mark).forEach((part, i) => {
    const head = text.trimEnd()
    const next = part.trimStart()
    if (i) alone.add(head ? head.length + 1 : 0)
    text = head && next ? head + ' ' + next : head + next
  })
  return { text, alone }
}
// Not part of a date, a time, a range, a version or a word.
const token = new RegExp(String.raw`(?<![\w.,/:-])[-−]?[$€£¥]?${digits}(?![\w/:-]|[.,]\d)`, 'g')
const letters = /\p{L}.*\p{L}.*\p{L}/u
function fromText($: CheerioAPI, decimal: Decimal) {
  // A cell that holds only a number was read by its row and column. The rest of a table
  // is text like any other: "165 points by …" in a cell is found here.
  $('table').each((_, element) => {
    const table = $(element)
    if (table.find('table').length) return
    table.find('tr').each((_, row) => {
      const cells = $(row).children('th,td')
      if (cells.length < 2) return
      cells.each((_, cell) => {
        if (writtenNumber(clean($(cell).text()), decimal) !== undefined) $(cell).empty()
      })
    })
  })
  $('script,style,noscript,template,svg,select,head').remove()
  // A price in a box of its own is data. The same figure inside a sentence is a mention.
  $('body *').each((_, element) => {
    const node = $(element)
    if (node.children().length) return
    const own = node.text()
    if (own.length > 40 || !written.test(own.trim())) return
    // Within a sentence it is still a mention, whatever element wraps it.
    if (clean(node.parent().text()).length <= aloneWithin) node.prepend(mark)
  })
  // A space at every element edge keeps the order of the page and never joins two numbers.
  $('body *').prepend(' ').append(' ')
  const { text, alone } = unmarked(clean($('body').text()))
  const found: Candidate[] = []
  const seen = new Map<string, number>()
  for (const match of text.matchAll(token)) {
    const colombian = /COL\$\s*$/i.test(text.slice(Math.max(0, match.index - 10), match.index))
    const value = writtenNumber(match[0], colombian ? ',' : decimal)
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
    // A plus sign is written before the number but is not part of it.
    const displayed =
      alone.has(match.index) || (text[match.index - 1] === '+' && alone.has(match.index - 1))
    found.push({
      ...(displayed ? { alone: true as const } : {}),
      locator,
      label: `${locator.before} … ${locator.after}`.trim(),
      value,
      evidence: clean(`${locator.before} ${match[0]}${tail}`),
      unit: colombian ? 'COP' : unitOf(match[0] + locator.after.slice(0, 2), decimal),
      spot: { before: locator.before.split(' ').slice(-4).join(' '), text: match[0] },
    })
  }
  // Two numbers with the same words around them cannot be told apart later.
  const single = found.filter((candidate) => seen.get(locatorKey(candidate.locator)) === 1)
  return { found: single, text }
}

function parseJson(raw: string, contentType: string) {
  if (!/json/i.test(contentType) && !/^\s*[[{]/.test(raw)) return
  try {
    return { body: JSON.parse(raw) as unknown }
  } catch {
    return
  }
}
/**
 * An element of an XML answer as a row: its attributes and its children are its fields,
 * and a tag that repeats is a list of rows. A feed is then read like a JSON one.
 */
function xmlRow($: CheerioAPI, node: ReturnType<CheerioAPI>, depth = 0): unknown {
  const children = node.children()
  const attributes = node.attr() ?? {}
  if (!children.length && !Object.keys(attributes).length) return clean(node.text())
  if (depth > maxDepth) return
  const row: Row = { ...attributes }
  const text = children.length ? '' : clean(node.text())
  if (text) row['#text'] = text
  const lists = new Map<string, unknown[]>()
  children.each((_, child) => {
    const list = lists.get(child.name) ?? []
    list.push(xmlRow($, $(child), depth + 1))
    lists.set(child.name, list)
  })
  for (const [name, list] of lists) row[name] = list.length === 1 ? list[0] : list
  return row
}
function parseXml(raw: string, contentType: string) {
  const declared = /xml/i.test(contentType) && !/html/i.test(contentType)
  const looksLike = /^\s*<\?xml/i.test(raw) && !/<html[\s>]/i.test(raw.slice(0, 2000))
  if (!declared && !looksLike) return
  const $ = load(raw, { xml: true })
  const top = $.root().children().first()
  return top.length ? { body: xmlRow($, top) } : undefined
}
/** A JSON answer, or an XML one as the same kind of rows and fields. */
const parseData = (raw: string, contentType: string) =>
  parseJson(raw, contentType) ?? parseXml(raw, contentType)
/**
 * Every number that can be found again later, in the order of the page. Without a
 * decimal mark, the language that the page declares decides it.
 */
export function findNumbers(raw: string, contentType: string, mark?: Decimal) {
  const json = parseData(raw, contentType)
  if (json) {
    const decimal: Decimal = '.'
    const context = raw.slice(0, contextLength)
    const base = isRow(json.body) && isRow(json.body.rates) ? json.body.base : undefined
    const baseCurrency = typeof base === 'string' && /^[A-Z]{3}$/.test(base) ? base : undefined
    return { title: '', decimal, candidates: fromJson(json.body), context, baseCurrency }
  }
  return fromPage(raw, mark)
}
/** The numbers of a page: its offers, the cells of its tables and its text. */
function fromPage(raw: string, mark?: Decimal) {
  const $ = load(raw)
  const title = clean($('title').first().text()).slice(0, maxLabel)
  const decimal = mark ?? decimalOf($('html').attr('lang'))
  // Tables first: reading the text removes them from the document.
  const offers = fromOffers($)
  const cells = fromTables($, decimal)
  const { found, text } = fromText($, decimal)
  const context = clean(title + '. ' + text).slice(0, contextLength)
  return { title, decimal, candidates: [...offers, ...cells, ...found], context }
}
function matching(raw: string, contentType: string, { locator, decimal }: Omit<Recipe, 'url'>) {
  const json = locator.kind === 'json' ? parseData(raw, contentType) : undefined
  if (json && locator.kind === 'json') {
    // A path is followed directly, so a position still works in a list that now has names.
    const hit = jsonAt(json.body, locator.path)
    return hit ? [hit] : []
  }
  const key = locatorKey(locator)
  // A recipe written when a feed in XML was read as a page still finds its number that way.
  const found = parseJson(raw, contentType)
    ? findNumbers(raw, contentType, decimal)
    : fromPage(raw, decimal)
  return found.candidates.filter((candidate) => locatorKey(candidate.locator) === key)
}
/**
 * Follow a recipe. Listing and reading share one path, so a number offered to the owner
 * is always found the same way afterwards.
 */
export function pick(raw: string, contentType: string, recipe: Omit<Recipe, 'url'>) {
  const found = matching(raw, contentType, recipe)
  if (found.length !== 1)
    throw new Refusal('Source format changed or ambiguous. Reading withheld.', 'changed')
  const value = divided(found[0].value, recipe.divide)
  if (value === undefined)
    throw new Refusal('The value needs more than six decimal places after dividing.')
  return { value, evidence: found[0].evidence, spot: found[0].spot, label: found[0].label }
}
