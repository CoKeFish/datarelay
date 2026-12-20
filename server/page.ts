// Finds the numbers of a page or a JSON answer, each with a locator that survives new values.
import { load, type CheerioAPI } from 'cheerio'
import {
  divided,
  figureKey,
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
import { datePattern, datesIn, withoutDates } from './dates'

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
const pesos: Record<string, string> = { ar: 'ARS', cl: 'CLP', co: 'COP', mx: 'MXN', uy: 'UYU' }
const moneyOf: Record<string, string> = { ...pesos, br: 'BRL', pe: 'PEN', tr: 'TRY' }
const currencies = new Set(Intl.supportedValuesOf('currency'))
/** The money of the country that an address belongs to, when the address says one. */
function localMoney(host: string) {
  const [kind, country] = host.split('.').slice(-2)
  // Anyone can hold a name that ends in ".co". Only these kinds are of Colombia.
  if (country === 'co' && !/^(com|gov|org|edu|net)$/.test(kind)) return
  return moneyOf[country]
}
function unitOf(text: string, decimal: Decimal, local?: string) {
  if (text.includes('%')) return '%'
  // A dollar sign names many currencies. The country of the site says which one.
  if (text.includes('$')) {
    if (local && Object.values(pesos).includes(local)) return local
    return decimal === '.' ? 'USD' : ''
  }
  return symbols[/[€£¥]/.exec(text)?.[0] ?? ''] ?? ''
}
/** A unit that the heading of a column gives to all of it: "Price (USD)" or "Change %". */
function headingUnit(text = '') {
  if (/^%|%$|\(%\)/.test(text)) return '%'
  const said = /\(([^()]{1,4})\)|\b(?:in|en|em) ([A-Z]{3})$/.exec(text)
  const word = said?.[1] ?? said?.[2] ?? ''
  if (/^US\$$/i.test(word)) return 'USD'
  return symbols[word] ?? (currencies.has(word) ? word : '')
}
/**
 * What an exchange rate is counted in, when its row is a currency. A central bank does not
 * write it: in its own list a dollar is bought and sold for the money of the country.
 */
function quotedIn({ locator, label }: Candidate, host: string) {
  const row =
    locator.kind === 'table'
      ? /\b[A-Z]{3}\b/.exec(locator.row)?.[0]
      : locator.kind === 'json'
        ? locator.path.map((step) => parseRowStep(step)?.value).find(Boolean)
        : undefined
  if (!row || !currencies.has(row)) return ''
  // The European Central Bank says how much of each currency one euro buys.
  if (/(^|\.)ecb\.europa\.eu$/.test(host)) return row
  const field = locator.kind === 'json' ? locator.path.at(-1)! : label
  const isTrade = /buying|selling|compra|venta|venda|alış|satış/i.test(field)
  const local = localMoney(host)
  return isTrade && local && local !== row ? local : ''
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
/** Fields that name a record, and fields that say what its figure is measured in. */
const titleKeys = ['nombre', 'name', 'title', 'titulo', 'label']
const unitKeys = ['unidad_medida', 'unidad', 'unit', 'units']
const priceKey = /^(price|precio|rate|last|close)$/i
/** A unit written in words, as the code that contracts use. */
function unitWord(said: unknown, host: string) {
  const text = typeof said === 'string' ? clean(said) : ''
  if (/^(percent|percentage|porcentaje|porcentagem)$/i.test(text)) return '%'
  if (/^(us )?d[oó]lar(es)?$|^(us )?dollars?$/i.test(text)) return 'USD'
  if (/^euros?$/i.test(text)) return 'EUR'
  // "Pesos" names many currencies. The country of the site says which one.
  if (/^pesos?$/i.test(text)) return pesos[host.split('.').at(-1) ?? ''] ?? text
  return text.length <= 10 && /\p{L}/u.test(text) && !/\d/.test(text) ? text : ''
}
/** What the record around a figure says of it: `{"nombre": "Euro", "unidad_medida": "Pesos"}`. */
function described(row: Row, key: string, host: string): Pick<Candidate, 'unit' | 'name'> {
  const title = titleKeys.map((field) => row[field]).find((x) => typeof x === 'string' && x)
  const name = typeof title === 'string' ? clean(title).slice(0, 50) : ''
  const isFigure = figureKey.test(key)
  let unit = ''
  if (isFigure || priceKey.test(key)) {
    unit = unitWord(unitKeys.map((field) => row[field]).find(Boolean), host)
    // In `{"currency": "EUR", "rate": 1.07}` the euro is what has a price, not its unit.
    if (!unit && /^(amount|price|precio)$/i.test(key)) unit = unitWord(row.currency, host)
  }
  return name ? { unit, name } : { unit }
}
function jsonCandidate(path: string[], x: unknown, row?: Row, host = ''): Candidate | undefined {
  const value = numeric(x)
  if (value === undefined) return
  const label = pathText(path)
  const evidence = label + ' = ' + JSON.stringify(x)
  const about = row ? described(row, path.at(-1)!, host) : { unit: '' }
  return { locator: { kind: 'json', path }, label, value, evidence, ...about }
}
function fromJson(body: unknown, host: string) {
  const found: Candidate[] = []
  function visit(x: unknown, path: string[], row?: Row) {
    if (path.length > maxDepth || found.length >= maxFound) return
    const candidate = jsonCandidate(path, x, row, host)
    if (candidate) found.push(candidate)
    else if (Array.isArray(x)) {
      const key = rowKey(x)
      x.forEach((child, i) =>
        visit(child, [...path, key ? rowStep(key, String(child[key])) : String(i)]),
      )
    } else if (isRow(x)) {
      for (const [key, child] of Object.entries(x))
        if (key.length <= maxLabel) visit(child, [...path, key], x)
    }
  }
  visit(body, [])
  return found
}
/** Follow a path. In a list, a step is a position or names exactly one row. */
function jsonAt(body: unknown, path: string[]) {
  let node = body
  let row: Row | undefined
  for (const step of path) {
    row = isRow(node) ? node : undefined
    if (Array.isArray(node)) {
      const named = parseRowStep(step)
      const rows = named ? node.filter((x) => isRow(x) && String(x[named.key]) === named.value) : []
      if (named ? rows.length !== 1 : !/^\d+$/.test(step)) return
      node = named ? rows[0] : node[Number(step)]
    } else if (isRow(node) && Object.hasOwn(node, step)) node = node[step]
    else return
  }
  return jsonCandidate(path, node, row)
}
/** A place in a ranking, such as "3" or "#12": it moves, so it cannot name its row. */
const isRank = (text: string) => /^#?\d{1,4}\.?$/.test(text) && !isYear(text)
const isYear = (text: string) => /^(19|20)\d\d$/.test(text)
/** The words that name a row of a ranking: its next cell, as in "1 · India · 1,463,865,525". */
const rankedName = (texts: string[]) =>
  isRank(texts[0]) && /\p{L}{2}/u.test(texts[1]) ? texts[1].slice(0, maxLabel) : ''

/**
 * The cells of every table. `byPlace` finds the rows of a ranking by their position, the
 * way recipes did before such a row was known by its name.
 */
function fromTables($: CheerioAPI, decimal: Decimal, byPlace = false, local?: string) {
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
    /** The last row of a single cell: the heading of the rows with a bullet under it. */
    let section = ''
    table.find('tr').each((_, tr) => {
      const cells = $(tr).children('th,td').toArray()
      const texts = cells.map((cell) => clean($(cell).text()))
      if (texts.length === 1) section = texts[0].replace(/\[\w+\]/g, '').slice(0, 40)
      if (texts.length < 2) return
      // A row is known by its first cell, unless that cell is a number that will change.
      const labelled = writtenNumber(texts[0], decimal) === undefined
      const row = labelled ? texts[0].slice(0, maxLabel) : byPlace ? '' : rankedName(texts)
      const rowNth = nth(rows, row)
      const bullet = /^[•·]\s*(?=\p{L})/u
      const title = row
        ? bullet.test(row) && section
          ? section + ', ' + row.replace(bullet, '')
          : row
        : // A row found by its place. The year says which one it is today.
          'Row ' + (rowNth + 1) + (isYear(texts[0]) ? ` (${texts[0]})` : '')
      texts.forEach((text, column) => {
        const value = writtenNumber(text, decimal)
        if (value === undefined) return
        // The only value of its row needs no column number.
        const place = header.length || texts.length > 2 ? 'column ' + (column + 1) : ''
        const parts = [title, header[column] || place, name]
        const label = parts.filter(Boolean).join(' · ')
        found.push({
          locator: { kind: 'table', table: name, tableNth, row, rowNth, column },
          label,
          value,
          evidence: label + ' = ' + text,
          unit: unitOf(text, decimal, local) || headingUnit(header[column]),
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
/** Words that name a side of a price and not the price of what. */
const side =
  /^(alış|ask|bid|buy|close|compra|high|low|máximo|mínimo|open|precio|price|satış|sell|venda|venta)$/iu
/**
 * The label of a number on display: the words before it in the smallest box that has any.
 * The words after it belong to the next box, so they say nothing of this one.
 */
function boxLabel($: CheerioAPI, node: ReturnType<CheerioAPI>, dates: RegExp) {
  const plain = (part: ReturnType<CheerioAPI>) => clean(part.text().replaceAll(mark, ''))
  const own = plain(node)
  let label = ''
  let box = node.parent()
  for (let i = 0; i < 6 && box.length && !box.is('body'); i++, box = box.parent()) {
    const text = plain(box)
    if (text.length > 200) break
    if (!label) {
      const words = clean(text.slice(0, text.indexOf(own)))
      const before = withoutDates(words, dates).replace(/\s*:$/, '')
      if (!letters.test(before)) continue
      if (/\d/.test(before) || before.length > 60) break
      label = before
    }
    if (!side.test(label)) break
    // "Compra" needs the heading of its group: "Dólar blue, Compra".
    const leaves = box
      .find('*')
      .toArray()
      .filter((part) => !$(part).children().length)
    const heading = leaves
      .slice(
        0,
        leaves.findIndex((part) => part === node[0]),
      )
      .map((part) => plain($(part)))
      .find((part) => letters.test(part) && !side.test(part))
    if (heading && heading.length <= 40 && !/\d|:$/.test(heading)) return heading + ', ' + label
  }
  return label
}
/**
 * Take the marks out and keep where each marked number starts, with its label. The text is
 * as if they never were there.
 */
function unmarked(marked: string, names: string[]) {
  const alone = new Map<number, string>()
  let text = ''
  marked.split(mark).forEach((part, i) => {
    const head = text.trimEnd()
    const next = part.trimStart()
    if (i) alone.set(head ? head.length + 1 : 0, names[i - 1] ?? '')
    text = head && next ? head + ' ' + next : head + next
  })
  return { text, alone }
}
// Not part of a date, a time, a range, a version or a word.
const token = new RegExp(String.raw`(?<![\w.,/:-])[-−]?[$€£¥]?${digits}(?![\w/:-]|[.,]\d)`, 'g')
const letters = /\p{L}.*\p{L}.*\p{L}/u
/** Beside a date a code of two capitals is a name too: "20 de diciembre UF $41.590,13". */
const names = /\p{L}.*\p{L}.*\p{L}|\p{Lu}{2}/u
type Found = Candidate & {
  /** Only a recipe written before can ask for it: part of a date, or named by one. */
  hidden?: true
}
function fromText($: CheerioAPI, decimal: Decimal, local?: string) {
  const dates = datePattern($('html').attr('lang'))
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
  const shown: ReturnType<CheerioAPI>[] = []
  $('body *').each((_, element) => {
    const node = $(element)
    if (node.children().length) return
    const own = node.text()
    if (own.length > 40 || !written.test(own.trim())) return
    // Within a sentence it is still a mention, whatever element wraps it.
    if (clean(node.parent().text()).length > aloneWithin) return
    node.prepend(mark)
    shown.push(node)
  })
  // A space at every element edge keeps the order of the page and never joins two numbers.
  $('body *').prepend(' ').append(' ')
  const labels = shown.map((node) => boxLabel($, node, dates))
  const { text, alone } = unmarked(clean($('body').text()), labels)
  const spans = datesIn(text, dates)
  /** The words before a place, up to the nearest other number. */
  const wordsTo = (end: number) =>
    clean(text.slice(Math.max(0, end - 200), end).replace(/^.*\d/, ''))
  /**
   * The name of a value that follows a date, whose words would change every day: the words
   * after the date or, when there are none, the ones before it.
   */
  function nameAfter(end: number, i: number) {
    const value = end
    for (; i >= 0 && !/\d/.test(text.slice(spans[i].end, end)); i--) {
      const rest = clean(text.slice(spans[i].end, end))
      if (names.test(rest)) return { words: rest, start: end }
      end = spans[i].start
    }
    if (end === value) return
    while (/[\s([,:–-]/.test(text[end - 1] ?? '')) end--
    return { words: wordsTo(end), start: end }
  }
  const found: Found[] = []
  const renames = new Set<Found>()
  const seen = new Map<string, number>()
  let listed = 0
  let last = -1
  for (const match of text.matchAll(token)) {
    while (last + 1 < spans.length && spans[last + 1].end <= match.index) last++
    const inside = spans[last + 1]
    const dated = Boolean(inside?.whole && inside.start <= match.index)
    const ahead = text.slice(Math.max(0, match.index - 10), match.index)
    const colombian = /COL\$\s*$/i.test(ahead)
    // "US$ 12", "R$ 12" and "$ 12": the sign is written apart from the number.
    const signed = /(?:^|[^\p{L}])(US|R)?\$\s*$/iu.exec(ahead)
    const money =
      signed &&
      { us: 'USD', r: 'BRL', '': unitOf('$', ',', local) }[(signed[1] ?? '').toLowerCase()]
    const value = writtenNumber(match[0], colombian ? ',' : decimal)
    if (value === undefined || listed >= maxFound) continue
    const end = match.index + match[0].length
    const tail = text
      .slice(end, end + 200)
      .replace(/\d.*$/, '')
      .slice(0, 30)
    // A plus sign is written before the number but is not part of it.
    const name =
      alone.get(match.index) ?? (text[match.index - 1] === '+' && alone.get(match.index - 1))
    const add = (words: string, start: number, hidden: boolean) => {
      const locator = { kind: 'text', before: words.slice(-maxLabel), after: clean(tail) } as const
      const near = start < match.index ? clean(text.slice(start, match.index)) : locator.before
      found.push({
        ...(hidden ? { hidden: true as const } : {}),
        ...(typeof name === 'string' ? { alone: true as const } : {}),
        ...(name ? { name } : {}),
        locator,
        label: `${locator.before} … ${locator.after}`.trim(),
        value,
        evidence: clean(`${locator.before} ${text.slice(start, end)}${tail}`),
        unit: colombian
          ? 'COP'
          : money || unitOf(match[0] + locator.after.slice(0, 2), decimal, local),
        spot: { before: near.split(' ').slice(-4).join(' '), text: match[0] },
      })
    }
    const words = wordsTo(match.index)
    const dateless = nameAfter(match.index, last)
    const direct = letters.test(words)
    const renamed = dateless && (dateless.words !== words || !direct) && names.test(dateless.words)
    if (direct) {
      listed++
      add(words, match.index, dated || Boolean(renamed))
      nth(seen, locatorKey(found.at(-1)!.locator))
    }
    if (renamed && !dated) {
      add(dateless.words, dateless.start, false)
      renames.add(found.at(-1)!)
    }
  }
  // Two numbers with the same words around them cannot be told apart later. The names
  // without a date came last, so they give way to the ones that were there before.
  const fresh = new Map<string, number>()
  for (const { locator } of renames) nth(fresh, locatorKey(locator))
  const single = found.filter((one) => {
    const key = locatorKey(one.locator)
    return renames.has(one) ? !seen.has(key) && fresh.get(key) === 1 : seen.get(key) === 1
  })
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
export function findNumbers(raw: string, contentType: string, mark?: Decimal, host = '') {
  const json = parseData(raw, contentType)
  if (json) {
    const decimal: Decimal = '.'
    const context = raw.slice(0, contextLength)
    const base = isRow(json.body) && isRow(json.body.rates) ? json.body.base : undefined
    const baseCurrency = typeof base === 'string' && /^[A-Z]{3}$/.test(base) ? base : undefined
    const candidates = fromJson(json.body, host)
    // `{"base": "USD", "rates": {"EUR": 0.93}}` counts euros.
    if (baseCurrency)
      for (const candidate of candidates) {
        const [parent, code] = candidate.locator.kind === 'json' ? candidate.locator.path : []
        if (parent === 'rates' && /^[A-Z]{3}$/.test(code)) candidate.unit ||= code
      }
    for (const candidate of candidates) candidate.unit ||= quotedIn(candidate, host)
    return { title: '', decimal, candidates, context, baseCurrency }
  }
  const page = fromPage(raw, mark, false, host)
  return { ...page, candidates: page.candidates.filter(({ hidden }) => !hidden) }
}
/** The numbers of a page: its offers, the cells of its tables and its text. */
function fromPage(raw: string, mark?: Decimal, byPlace = false, host = '') {
  const $ = load(raw)
  const title = clean($('title').first().text()).slice(0, maxLabel)
  const decimal = mark ?? decimalOf($('html').attr('lang'))
  // Tables first: reading the text removes them from the document.
  const offers = fromOffers($)
  const local = localMoney(host)
  const cells = fromTables($, decimal, byPlace, local)
  for (const cell of cells) cell.unit ||= quotedIn(cell, host)
  const { found, text } = fromText($, decimal, local)
  const context = clean(title + '. ' + text).slice(0, contextLength)
  const candidates: Found[] = [...offers, ...cells, ...found]
  return { title, decimal, candidates, context }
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
    : fromPage(raw, decimal, locator.kind === 'table' && !locator.row)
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
  const { evidence, spot, label, name } = found[0]
  return { value, evidence, spot, label, name }
}
