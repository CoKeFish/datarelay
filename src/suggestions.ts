import {
  figureKey,
  parseRowStep,
  type Candidate,
  type DataList,
  type FieldDescription,
  type Guidance,
  type Inspection,
  type Locator,
  maxLabel,
} from './recipe'
import { holders } from './directory'

const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []
const names = [
  ['price', 'precio', 'preço'],
  ['final', 'final', 'final'],
  ['original', 'original', 'original'],
  ['discount', 'descuento', 'desconto'],
  ['temperature', 'temperatura', 'temperatura'],
  ['humidity', 'humedad', 'umidade'],
  ['current', 'actual', 'atual'],
  ['volume', 'volumen', 'volume'],
  ['change', 'cambio', 'variação'],
  ['total', 'total', 'total'],
  ['amount', 'importe', 'valor'],
  ['rate', 'tasa', 'taxa'],
  ['high', 'máximo', 'máximo'],
  ['low', 'mínimo', 'mínimo'],
  ['stock', 'existencias', 'estoque'],
  ['balance', 'saldo', 'saldo'],
  ['cost', 'costo', 'custo'],
  ['sales', 'ventas', 'vendas'],
  ['supply', 'oferta', 'oferta'],
  ['market', 'mercado', 'mercado'],
  ['cap', 'capitalización', 'capitalização'],
  ['last', 'último', 'último'],
]
const dictionary = new Map(
  names.flatMap((row) => row.map((term) => [words(term)[0], row] as const)),
)
const aliases = new Map([
  ['rates', 'rate'],
  ['precio', 'price'],
  ['precios', 'price'],
  ['prices', 'price'],
  ['cuesta', 'price'],
  ['custa', 'price'],
  ['edicion', 'edition'],
  ['edicao', 'edition'],
  ['regular', 'original'],
  ['habitual', 'original'],
  ['final', 'current'],
  ['rebaja', 'discount'],
  ['resena', 'reviews'],
  ['resenas', 'reviews'],
  ['avaliacoes', 'reviews'],
  ['temp', 'temperature'],
  ['valor', 'amount'],
  ['dolar', 'usd'],
  ['dollar', 'usd'],
  ['dolares', 'usd'],
  ['dollars', 'usd'],
  ['euro', 'eur'],
  ['euros', 'eur'],
  ['libra', 'gbp'],
  ['pound', 'gbp'],
  ['cotizacion', 'rate'],
  ['cotacao', 'rate'],
  ['cambio', 'rate'],
  ['exchange', 'rate'],
  ['currency', 'rate'],
  ['currencies', 'rate'],
  ['divisa', 'rate'],
  ['divisas', 'rate'],
  ['moneda', 'rate'],
  ['monedas', 'rate'],
  ['moeda', 'rate'],
  ['moedas', 'rate'],
  ['porcentaje', '%'],
  ['percent', '%'],
  ['porcentagem', '%'],
])
const token = (w: string) => aliases.get(w) ?? dictionary.get(w)?.[0] ?? w
const skip = new Set(
  words(
    'el la los las un una para de del en y a que es quiero saber cual me muestra dame cuanto por o os as um uma do dos da das em qual quero saber the of in a an for to show me what is how much',
  ),
)
/** Words of a title that say nothing of its subject. */
const filler = new Set(
  words(
    'and the for with from your you are com org net www con los las del por una para uma dos das',
  ),
)
const metadata =
  /\b(id|timestamp|version|updated|created|year|date|time|page|offset|precision|decimals|latitude|longitude|index|rank|height|width|copyright|phone|zip|postal)\b/
// "amount" and "value" name the figure of a record: `{"nombre": "Dólar", "valor": 1012.7}`.
const useful =
  /\b(price|discount|temperature|humidity|volume|total|rate|balance|cost|sales|stock|supply|amount|value|buying|selling|compra|venta|venda)\b/
const readable = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const fieldName = (s: string, lang: number) =>
  title(
    readable(s)
      .split(' ')
      .map((part) => dictionary.get(words(part)[0])?.[lang] ?? part)
      .join(' '),
  )

/** The currencies and coins whose name beside a value on display makes it a price. */
const currencies =
  /\b(usd|eur|gbp|jpy|cop|ars|mxn|brl|clp|pen|try|cad|aud|chf|cny|inr|btc|eth|xlm|usdc|usdt)\b/
/** A number next to the name of a month is part of a date. */
const months =
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|janeiro|fevereiro|marco|maio|junho|julho|setembro|outubro|novembro|dezembro)$/
/** A number stands out from this score on: it has a unit, or a name that says what it is. */
const relevant = 8
/** A unit and a name that says what the number is. */
const named = 22
/** How far a price shown in a box of its own moves ahead of the other numbers. */
const onDisplay = 16
/** One oracle holds this many numbers at most. Never suggest more than fit. */
export const most = 8

/** Only describe what the source identifies. Values, units and recipes stay untouched. */
export function guidanceFor(found: Inspection, language: string, request = ''): Guidance {
  const lang = language === 'es' ? 1 : language === 'pt' ? 2 : 0
  const currencies = new Intl.DisplayNames(['en', 'es', 'pt'][lang], {
    type: 'currency',
    fallback: 'none',
  })
  const fields = found.candidates.map(({ locator, label, name: said }): FieldDescription => {
    if (locator.kind === 'offer') {
      const name = {
        price: ['Current price', 'Precio actual', 'Preço atual'],
        original: ['Original price', 'Precio original', 'Preço original'],
        discount: ['Discount', 'Descuento', 'Desconto'],
      }[locator.metric][lang]
      return { name, detail: label.slice(0, label.lastIndexOf(' · ')) }
    }
    if (locator.kind === 'table') {
      const [row, ...columns] = label.split(' · ')
      return { name: row, detail: columns.join(' · ') }
    }
    if (locator.kind === 'text') {
      if (said) return { name: said, detail: '' }
      // The words kept before a number can start in the middle of one: leave it out.
      const whole =
        locator.before.length >= maxLabel ? locator.before.replace(/^\S*\s/, '') : locator.before
      const before = whole
        .split(/[.!?]\s/)
        .at(-1)
        ?.trim()
      return {
        name: before || locator.after || label,
        detail: locator.after.replace(/^[%,.):;\s]+/, ''),
      }
    }
    const path = locator.path
    const key = path.at(-1) ?? ''
    if (path.length === 2 && path[0] === 'rates' && /^[A-Z]{3}$/.test(key)) {
      const name = currencies.of(key)
      if (name)
        return {
          name: title(name) + ' (' + key + ')',
          detail: found.baseCurrency
            ? [
                key + ' per ' + found.baseCurrency,
                key + ' por ' + found.baseCurrency,
                key + ' por ' + found.baseCurrency,
              ][lang]
            : ['Exchange rate', 'Tipo de cambio', 'Taxa de câmbio'][lang],
        }
    }
    const context = path
      .slice(0, -1)
      .map((k) => parseRowStep(k)?.value ?? readable(k))
      .filter(Boolean)
    const field = fieldName(key, lang) || label
    // `{"uf": {"nombre": "Unidad de fomento (UF)", "valor": 41590}}` is the UF, not a "value".
    const subject = said ?? holderName(path)
    if (figureKey.test(key) && subject) return { name: title(subject), detail: '' }
    return { name: field, detail: said ?? context.slice(-2).join(' · ') }
  })
  const lists = listsOf(found, fields, lang)
  const suggestions = suggest(found.candidates, fields, lists, request, found.title)
  return { request, fields, lists, suggestions }
}

/** The key that holds a figure, when it says what the figure is: "uf" in `uf.valor`. */
function holderName(path: string[]) {
  const holder = path.at(-2) ?? ''
  const says = /\p{L}{2}/u.test(holder) && !parseRowStep(holder) && !holders.has(holder)
  return says ? readable(holder) : undefined
}

/**
 * The step of a JSON path that tells the rows of a list apart, if it has one. A row
 * found by name comes first. Otherwise it is the outermost position.
 */
function rowStepOf(path: string[]) {
  for (let i = path.length - 1; i >= 0; i--) if (parseRowStep(path[i])) return i
  return path.findIndex((step) => /^\d+$/.test(step))
}
/** Keys of a plain object that are codes or dates name its rows, as in `rates.EUR`. */
const rowLike = /^([A-Z][A-Z0-9]{1,7}|\d{4}(-\d{2}){0,2})$/

/**
 * The tables and lists of a page: numbers that share a column, or a field of every row.
 * A whole table can then be picked at once. Nothing is invented: each row is a candidate.
 */
export function listsOf(found: Inspection, fields: FieldDescription[], lang = 0): DataList[] {
  type Group = DataList & { order: number; map: boolean }
  const groups = new Map<string, Group>()
  const add = (
    key: string,
    name: string,
    column: string,
    index: number,
    label: string,
    map = false,
  ) => {
    const group = groups.get(key) ?? { name, column, rows: [], labels: [], order: index, map }
    group.rows.push(index)
    group.labels.push(label)
    groups.set(key, group)
  }
  const tables = new Set(
    found.candidates.flatMap(({ locator }) =>
      locator.kind === 'table' ? [locator.table + '\n' + locator.tableNth] : [],
    ),
  )
  found.candidates.forEach(({ locator, label }, index) => {
    if (locator.kind === 'table') {
      const { table, tableNth, column, row, rowNth } = locator
      // A page with one table and no caption is known by its own title.
      const name =
        table ||
        (tables.size === 1 && found.title) ||
        ['Table', 'Tabla', 'Tabela'][lang] + ' ' + (tableNth + 1)
      const header = fields[index].detail.split(' · ')[0]
      const rowName = row ? (rowNth ? `${row} (${rowNth + 1})` : row) : label.split(' · ')[0]
      add(['t', table, tableNth, column].join('\n'), name, header, index, rowName)
    } else if (locator.kind === 'json') {
      const { path } = locator
      const at = rowStepOf(path)
      if (at >= 0) {
        // A series inside a row, such as a week of prices, is not a column of the list.
        if (path.slice(at + 1).some((part) => /^\d+$/.test(part))) return
        const step = path[at]
        const key = ['j', ...path.slice(0, at), '*', ...path.slice(at + 1)].join('\n')
        const column = path
          .slice(at + 1)
          .map((part) => fieldName(part, lang))
          .join(' · ')
        const rowName = parseRowStep(step)?.value ?? '#' + (Number(step) + 1)
        add(key, readable(path.slice(0, at).at(-1) ?? ''), column, index, rowName)
      } else if (path.length > 1 && rowLike.test(path.at(-1)!)) {
        const parent = path.slice(0, -1)
        const column =
          parent.at(-1) === 'rates' && found.baseCurrency
            ? ['per ', 'por ', 'por '][lang] + found.baseCurrency
            : ''
        add(
          ['m', ...parent].join('\n'),
          readable(parent.at(-1)!),
          column,
          index,
          path.at(-1)!,
          true,
        )
      }
    }
  })
  const scores = scoresOf(found.candidates, fields, found.title)
  return [...groups.values()]
    .filter((group) => group.rows.length > 1)
    .map((group) => ({
      group,
      score: Math.max(...group.rows.slice(0, 5).map((i) => scores[i].score)),
    }))
    .sort((a, b) => b.score - a.score || a.group.order - b.group.order)
    .map(({ group: { name, column, rows, labels } }) => ({ name, column, rows, labels }))
}

/** `lead` only orders: it never makes a number worth suggesting by itself. */
type Scored = { index: number; score: number; lead: number; primary: string[]; all: string[] }
/** How much each number looks like data someone would track, before any request. */
function scoresOf(candidates: Candidate[], fields: FieldDescription[], title = ''): Scored[] {
  const first = candidates.find((c) => c.locator.kind === 'offer')?.locator
  // What the page is about, in its own words.
  const subject = new Set(
    words(title).filter((word) => word.length > 2 && !skip.has(word) && !filler.has(word)),
  )
  return candidates.map(({ label, unit, evidence, locator, value, alone, spot }, index) => {
    const field = fields[index]
    // In running text only the words right next to the number describe it.
    const near =
      locator.kind === 'text'
        ? [...words(locator.before).slice(-4), ...words(locator.after).slice(0, 2)]
        : []
    const key =
      locator.kind === 'json'
        ? (locator.path.at(-1) ?? '')
        : locator.kind === 'offer'
          ? locator.metric
          : locator.kind === 'text'
            ? near.join(' ')
            : label
    const described = locator.kind === 'text' ? '' : ' ' + field.name
    const primary = words(key + described).map(token)
    const all = words([label, field.name, field.detail, evidence, unit].join(' ')).map(token)
    if (unit === '%') all.push('%')
    // What a record calls itself can hold any word, such as the "index" of a price index. Only
    // its key says whether the number is data.
    const keys =
      locator.kind === 'json' && figureKey.test(key)
        ? words(key).map(token).join(' ')
        : primary.join(' ')
    // A field takes the meaning of the group it is in: `price_overview.final` is a price.
    const group =
      locator.kind === 'json'
        ? (locator.path
            .slice(0, -1)
            .filter((step) => !parseRowStep(step) && !/^\d+$/.test(step))
            .at(-1) ?? '')
        : ''
    const inherited = !metadata.test(keys) && useful.test(words(group).map(token).join(' '))
    // A page in Spanish that writes "$1.670" does not say which currency it means, so the
    // number has no unit. It is still an amount of money.
    const money =
      locator.kind === 'text' &&
      /^[-−]?[$€£¥]/.test(spot?.text ?? evidence.slice(locator.before.length).trimStart())
    // So is a number in a box of its own after the name of a currency: "USD … 337.76".
    // A count beside the name of a coin is whole. A price rarely is.
    const quoted =
      alone === true &&
      locator.kind === 'text' &&
      !Number.isInteger(value) &&
      currencies.test(words(locator.before).slice(-4).map(token).join(' '))
    const cash = money || quoted || (Boolean(unit) && unit !== '%')
    // In running text "population" is a word of the sentence. In a table it is the data.
    const counted = locator.kind === 'table' && /\bpopulation\b/.test(keys)
    let score =
      (useful.test(keys) || counted ? 14 : inherited ? 10 : 0) +
      (unit || cash ? 8 : 0) +
      (locator.kind === 'table' ? 8 : 0)
    // A price on display comes before a figure that a sentence mentions, and a number
    // beside the words of the title before one about something else.
    const lead = (alone && cash ? onDisplay : 0) + (near.some((word) => subject.has(word)) ? 8 : 0)
    if (locator.kind === 'offer') {
      score += 40 + (sameOffer(first, locator) ? 32 : 0)
      if (locator.metric === 'price') {
        primary.push('current')
        score += 6
      }
    }
    // A huge whole number is an identifier or a time, except in a table for people.
    const huge = value > 1e9 && Number.isInteger(value) && locator.kind !== 'table'
    if (metadata.test(keys) || huge) score -= 18
    if (locator.kind === 'text' && isDate(locator, value, unit)) score -= 30
    // The same holds in a table: the year of a calendar or a date picker is not data.
    if (locator.kind === 'table' && isYear(value, unit)) score -= 30
    // A figure with decimals in a box of its own, after its name, is on display: an
    // indicator such as "Unidad de fomento (UF) 41.590,13". A whole number alone is more
    // often a count, a page or a year.
    if (locator.kind === 'text' && alone && !cash && !Number.isInteger(value)) score += relevant
    if (locator.kind === 'json' && locator.path[0] === 'rates' && field.name.includes('(')) {
      score += 16
      if (['USD', 'EUR', 'GBP'].includes(key)) score += 3
      all.push('rate', 'price')
    }
    if (key === 'amount' && locator.kind === 'json' && locator.path.length === 1) score -= 3
    return { index, score, lead, primary, all }
  })
}
const sameOffer = (first: Locator | undefined, locator: Locator) =>
  first?.kind === 'offer' && locator.kind === 'offer' && first.packageId === locator.packageId
/** "December 17", "17 December" and a bare year are dates, not data. */
function isDate(locator: Locator & { kind: 'text' }, value: number, unit: string) {
  const after = words(locator.after)[0] ?? ''
  const before = words(locator.before).at(-1) ?? ''
  if (months.test(after) || months.test(before)) return true
  return isYear(value, unit)
}
/** A whole number that reads like a year, with nothing that says otherwise. */
export const isYear = (value: number, unit: string) =>
  !unit && Number.isInteger(value) && value >= 1900 && value <= 2100

function rank(
  candidates: Candidate[],
  fields: FieldDescription[],
  request: string,
  title?: string,
) {
  const query = words(request)
    .filter((w) => !skip.has(w))
    .map(token)
  if (request.includes('%')) query.push('%')
  const ranked = scoresOf(candidates, fields, title)
    .map(({ index, score, lead, primary, all }) => {
      let hits = 0
      for (const term of query) {
        const weight = primary.includes(term)
          ? 80
          : all.includes(term)
            ? 45
            : primary.some((w) => w.startsWith(term))
              ? 30
              : all.some((w) => w.startsWith(term))
                ? 16
                : 0
        if (weight) {
          score += weight
          hits++
        }
      }
      return { index, score, lead, hits }
    })
    .filter((row) => !query.length || row.hits > 0)
    .sort((a, b) => b.hits - a.hits || b.score + b.lead - (a.score + a.lead) || a.index - b.index)
  return {
    searching: query.length > 0,
    ranked: ranked.filter((row) => row.hits === ranked[0].hits),
  }
}

/** Rank indices, never reorder the actual list. Expose even low-scoring metadata on explicit search. */
export function rankFields(
  candidates: Candidate[],
  fields: FieldDescription[],
  request: string,
  title?: string,
) {
  return rank(candidates, fields, request, title).ranked.map((row) => row.index)
}

/**
 * The numbers worth showing first. With a request, its closest matches. Without one,
 * every number that stands out, except the rows of a long list: the list stands for them.
 */
export function suggest(
  candidates: Candidate[],
  fields: FieldDescription[],
  lists: DataList[],
  request: string,
  /** The title of the page, which says what it is about. */
  title?: string,
) {
  const { searching, ranked } = rank(candidates, fields, request, title)
  // The only number of a page is the one to offer, unless it is a date or the like: the
  // year in the footer of a page that draws everything else with scripts.
  if (!searching && candidates.length === 1) return ranked[0].score >= 0 ? [0] : []
  if (searching) {
    const best = ranked[0]?.score ?? 0
    return ranked
      .filter((row) => row.score >= best * 0.75)
      .slice(0, most)
      .map((row) => row.index)
  }
  const long = new Set(lists.filter((list) => list.rows.length > most).flatMap((list) => list.rows))
  // On a page with tables, lists or offers, a number in running text needs a name too.
  const structured = lists.length > 0 || candidates.some((c) => c.locator.kind === 'offer')
  const bar = (index: number) =>
    structured && candidates[index].locator.kind === 'text' ? named : relevant
  return ranked
    .filter((row) => row.score >= bar(row.index) && !long.has(row.index))
    .slice(0, most)
    .map((row) => row.index)
}
