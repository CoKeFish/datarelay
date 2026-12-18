import { parseRowStep, type Candidate, type FieldDescription, type Inspection } from './recipe'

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
const metadata =
  /\b(id|timestamp|version|updated|created|year|date|time|page|offset|precision|decimals|latitude|longitude|index|rank|height|width|copyright|phone|zip)\b/
const useful =
  /\b(price|discount|temperature|humidity|volume|total|rate|balance|cost|sales|stock|supply)\b/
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

/** Only describe what the source identifies. Values, units and recipes stay untouched. */
export function guidanceFor(found: Inspection, language: string, request = '') {
  const lang = language === 'es' ? 1 : language === 'pt' ? 2 : 0
  const currencies = new Intl.DisplayNames(['en', 'es', 'pt'][lang], {
    type: 'currency',
    fallback: 'none',
  })
  const fields = found.candidates.map(({ locator, label }): FieldDescription => {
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
      const before = locator.before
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
    const detail = context.slice(-2).join(' · ') || ''
    return { name: fieldName(key, lang) || label, detail }
  })
  return { request, fields, suggestions: rankFields(found.candidates, fields, request).slice(0, 3) }
}

/** Rank indices, never reorder the actual list. Expose even low-scoring metadata on explicit search. */
export function rankFields(candidates: Candidate[], fields: FieldDescription[], request: string) {
  const query = words(request)
    .filter((w) => !skip.has(w))
    .map(token)
  if (request.includes('%')) query.push('%')
  const first = candidates.find((c) => c.locator.kind === 'offer')?.locator
  const ranked = candidates
    .map(({ label, unit, evidence, locator, value }, index) => {
      const field = fields[index]
      const key =
        locator.kind === 'json'
          ? (locator.path.at(-1) ?? '')
          : locator.kind === 'offer'
            ? locator.metric
            : label
      const primary = words(key + ' ' + field.name).map(token)
      const all = words([label, field.detail, evidence, unit].join(' ')).map(token)
      if (unit === '%') all.push('%')
      const keys = primary.join(' ')
      let score = (useful.test(keys) ? 14 : 0) + (unit ? 8 : 0) + (locator.kind === 'table' ? 4 : 0)
      if (locator.kind === 'offer') {
        score += 40 + (first?.kind === 'offer' && first.packageId === locator.packageId ? 32 : 0)
        if (locator.metric === 'price') {
          primary.push('current')
          score += 6
        }
      }
      if (metadata.test(keys) || (value > 1e9 && Number.isInteger(value))) score -= 18
      if (locator.kind === 'json' && locator.path[0] === 'rates' && field.name.includes('(')) {
        score += 16
        if (['USD', 'EUR', 'GBP'].includes(key)) score += 3
        all.push('rate', 'price')
      }
      if (!query.length && key === 'amount' && locator.kind === 'json' && locator.path.length === 1)
        score -= 3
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
      return { index, score, hits }
    })
    .filter((row) => !query.length || row.hits > 0)
    .sort((a, b) => b.hits - a.hits || b.score - a.score || a.index - b.index)
  return ranked.filter((row) => row.hits === ranked[0].hits).map((row) => row.index)
}
