import { referenceUrl, temperatureCheck } from './alternatives'
// The recipe that reads one number from a public address. A person or an agent writes it,
// and the server only does what it says. The browser, the server and the scripts share it.

/** What stopped a reading: the request itself, the site, or a page that no longer matches. */
export type RefusalReason = 'request' | 'blocked' | 'changed' | 'unreachable' | 'disagreement'
/** A refusal that is safe to show to whoever asked. */
export class Refusal extends Error {
  reason: RefusalReason
  constructor(message: string, reason: RefusalReason = 'request') {
    super(message)
    this.reason = reason
  }
}

/**
 * Where the number is. Nothing here depends on the number itself, so the same locator
 * finds the next value after the page changes.
 */
export type OfferMetric = 'price' | 'original' | 'discount'
/** The most characters kept of a label, a row name or the words before a number. */
export const maxLabel = 80

/** A key that only says "here is the figure". What it measures is said somewhere else. */
export const figureKey = /^(value|valor|amount|importe|monto)$/i

export type Locator =
  | { kind: 'offer'; packageId: string; currency: string; metric: OfferMetric }
  // Each step is a key. In a list it is a position, or a row step such as "?symbol=XLM".
  | { kind: 'json'; path: string[] }
  // A cell: the table by its caption, the row by its first cell and the column by position.
  | { kind: 'table'; table: string; tableNth: number; row: string; rowNth: number; column: number }
  // A number in running text, by the words right before and after it.
  | { kind: 'text'; before: string; after: string }

/** How to understand the text found. Each page writes numbers in its own way. */
export type Reader = {
  /** The decimal mark of the page. It decides whether "89.900" is 89900 or 89.9. */
  decimal: '.' | ','
  /** 100 when the page gives cents and people expect units. */
  divide: number
}
/** `via` is set when the page draws its numbers with scripts, so a browser must open it. */
export type Recipe = {
  url: string
  locator: Locator
  via?: 'browser'
  check?: typeof temperatureCheck
} & Reader
/** The table heading is display metadata. It never changes the encoded locator. */
export type WebField = Recipe & { unit: string; tableLabel?: string }
/** Where a number sits in the page: its own text and the words just before it. */
export type Spot = { before: string; text: string }
export type Candidate = {
  locator: Locator
  label: string
  value: number
  /** The text that was read, kept as evidence. */
  evidence: string
  /** A guess from the symbol next to the number. The owner can change it. */
  unit: string
  spot?: Spot
  /** What the source itself calls the number: a field of its record, or the label of its box. */
  name?: string
  /** The number is the whole text of its element: a value on display, not a mention. */
  alone?: true
}
/** An address that a page asked for its data, and how many numbers it holds. */
export type PageData = { url: string; numbers: number }
export type FieldDescription = { name: string; detail: string }
/**
 * Numbers that belong together: the rows of one column of a table, or one field of
 * every row of a list. `rows` are indices of candidates and `labels` name each row.
 */
export type DataList = { name: string; column: string; rows: number[]; labels: string[] }
export type Guidance = {
  request: string
  fields: FieldDescription[]
  /** The numbers that stand out, best first. None when nothing does. */
  suggestions: number[]
  lists: DataList[]
}
export type Inspection = {
  /** Guidance only. A candidate's original index and locator never change. */
  guidance?: Guidance
  baseCurrency?: string
  title: string
  decimal: Reader['decimal']
  total: number
  candidates: Candidate[]
  /** Set when the address was read with a key of the server. The recipe never holds it. */
  keyed?: true
  /** Set when a browser opened the page. The recipe then says so too. */
  via?: 'browser'
  /** What the page loaded while it opened. Only a browser sees it. */
  data?: PageData[]
}
/** What an agent adds to the number it chooses. The owner reviews all of it. */
export type Suggestion = { index: number; divide: number; unit: string; name: string }

export const exampleUrl = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP'
export const scales = [1, 10, 100, 1000, 1_000_000]
const maxUrl = 600
/** The registry rejects longer sources. */
const maxSource = 1024
const privateName = /^[\d.]+$|\.(localhost|test|invalid|local|lan|internal|home|arpa|onion)$/i
const secretName = /key|token|password|secret|auth|signature|^sig$/i

/** Accept only addresses that anyone can open: HTTPS, a public domain and no credentials. */
export function publicUrl(input: string) {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new Refusal('Enter a full HTTPS address.')
  }
  const host = url.hostname.replace(/\.$/, '')
  if (
    url.protocol !== 'https:' ||
    url.port ||
    input.includes('#') ||
    url.href.length > maxUrl ||
    !host.includes('.') ||
    host.includes(':') ||
    privateName.test(host)
  )
    throw new Refusal('Use a public HTTPS address with no port or fragment.')
  if (url.username || url.password || [...url.searchParams.keys()].some((k) => secretName.test(k)))
    throw new Refusal('Use a public address without API keys or credentials.')
  return url.href
}
/**
 * Where a site sends the reader on. The site chose that address and nobody keeps it, so
 * its length and the names in its query are its own business. It must still be public.
 */
export function publicHop(input: string) {
  const url = new URL(input)
  const host = url.hostname.replace(/\.$/, '')
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !host.includes('.') ||
    host.includes(':') ||
    privateName.test(host)
  )
    throw new Refusal('The address redirects to one that is not public.')
  return url.href
}

/**
 * Divide exactly, in millionths. A result that needs more than six decimal places cannot
 * be stored, so it is refused instead of rounded.
 */
export function divided(value: number, divide: number) {
  const millionths = Math.round(value * 1_000_000)
  return millionths % divide === 0 ? millionths / divide / 1_000_000 : undefined
}

/**
 * A step that finds the row of a list by one of its own values, so the row is found again
 * after the list changes order or length.
 */
export const rowStep = (key: string, value: string) => `?${key}=${value}`
export function parseRowStep(step: string) {
  const found = /^\?([^=]+)=(.*)$/s.exec(step)
  return found ? { key: found[1], value: found[2] } : undefined
}
function stepText(step: string) {
  if (/^[a-zA-Z_$][\w$]*$/.test(step)) return '.' + step
  return '[' + (parseRowStep(step) ? step.slice(1) : JSON.stringify(step)) + ']'
}
export const pathText = (path: string[]) => path.reduce((out, step) => out + stepText(step), '$')
/** A short name for a locator, for people. */
export function locatorText(locator: Locator) {
  if (locator.kind === 'offer') return '#' + locator.packageId + ' · ' + locator.metric
  if (locator.kind === 'json') return pathText(locator.path)
  if (locator.kind === 'text') return `${locator.before} … ${locator.after}`.trim()
  const row = locator.row || 'Row ' + (locator.rowNth + 1)
  return [row, 'column ' + (locator.column + 1), locator.table].filter(Boolean).join(' · ')
}

// The order is part of the format: equal locators must give equal text.
const members = {
  offer: ['packageId', 'currency', 'metric'],
  json: ['path'],
  table: ['table', 'tableNth', 'row', 'rowNth', 'column'],
  text: ['before', 'after'],
} as const
/** The locator as text. Equal locators give equal text. */
export function locatorKey(locator: Locator) {
  const params = new URLSearchParams({ kind: locator.kind })
  const values = locator as unknown as Record<string, string | number | string[]>
  for (const name of members[locator.kind])
    for (const item of [values[name]].flat()) params.append(name, String(item))
  return params.toString()
}
function parseLocator(params: URLSearchParams): Locator | null {
  const text = (name: string) => params.get(name) ?? ''
  const count = (name: string) => Number(params.get(name))
  switch (params.get('kind')) {
    case 'offer': {
      const packageId = text('packageId'),
        currency = text('currency'),
        metric = text('metric')
      if (
        !/^\d{1,15}$/.test(packageId) ||
        !/^[A-Z]{3}$/.test(currency) ||
        !(metric === 'price' || metric === 'discount' || metric === 'original')
      )
        return null
      return { kind: 'offer', packageId, currency, metric }
    }
    case 'json':
      return { kind: 'json', path: params.getAll('path') }
    case 'table':
      return {
        kind: 'table',
        table: text('table'),
        tableNth: count('tableNth'),
        row: text('row'),
        rowNth: count('rowNth'),
        column: count('column'),
      }
    case 'text':
      return { kind: 'text', before: text('before'), after: text('after') }
    default:
      return null
  }
}

/**
 * The source of a rule: the address, with the rest of the recipe in its fragment. It is
 * stored on-chain, so anyone can see what is read and repeat the reading.
 */
export function encodeSource(recipe: Recipe) {
  const { url, locator, decimal, divide, via, check } = recipe
  const reader = new URLSearchParams({ decimal, divide: String(divide) })
  if (via) reader.set('via', via)
  if (check) {
    if (!referenceUrl(recipe)) throw new Refusal('Invalid temperature comparison.')
    reader.set('check', check)
  }
  const source = `${publicUrl(url)}#${locatorKey(locator)}&${reader}`
  if (source.length > maxSource)
    throw new Refusal('This address and field are too long to store. Try a shorter address.')
  return source
}
/** Undo `encodeSource`. Anything that does not round-trip exactly is refused. */
export function decodeSource(source: string): Recipe | null {
  const mark = source.indexOf('#')
  const params = new URLSearchParams(mark < 0 ? '' : source.slice(mark + 1))
  const locator = parseLocator(params)
  const decimal = params.get('decimal')
  const divide = Number(params.get('divide'))
  if (!locator || !scales.includes(divide)) return null
  if (decimal !== '.' && decimal !== ',') return null
  const via = params.get('via')
  if (via !== null && via !== 'browser') return null
  try {
    const recipe: Recipe = { url: source.slice(0, mark), locator, decimal, divide }
    if (via) recipe.via = via
    if (params.get('check') === temperatureCheck) recipe.check = temperatureCheck
    return encodeSource(recipe) === source ? recipe : null
  } catch {
    return null
  }
}

const term = (text: string) => encodeURIComponent(text).replace(/-/g, '%2D')
/**
 * A link that opens the page itself and highlights the number, in the browsers that
 * understand text fragments. Nothing of the page passes through DataRelay.
 */
export const spotUrl = (url: string, { before, text }: Spot) =>
  `${url}#:~:text=${before ? term(before) + '-,' : ''}${term(text)}`
