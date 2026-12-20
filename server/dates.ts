// Dates and times in the text of a page. A number inside one is not data, and the value
// right after one still belongs to the words before it: "UF (20 de diciembre) $41.590,13".

/** Names of the months as people of a language write them, alone and beside a day. */
function monthsOf(language: string) {
  const names = new Set<string>()
  for (const options of [{}, { day: 'numeric' }] as const)
    for (const month of ['long', 'short'] as const) {
      const format = new Intl.DateTimeFormat(language, { ...options, month, calendar: 'gregory' })
      for (let i = 0; i < 12; i++) {
        const part = format
          .formatToParts(new Date(Date.UTC(2026, i, 15, 12)))
          .find(({ type }) => type === 'month')
        const name = part?.value.replace(/\.$/, '') ?? ''
        // "12月" is read by the pattern of whole dates.
        if (/^\p{L}{3,}$/u.test(name)) names.add(name)
      }
    }
  return names
}
const common = ['en', 'es', 'pt'].flatMap((language) => [...monthsOf(language)])

const year = String.raw`(?:1[5-9]|20)\d{2}`
const time = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s?(?:[ap]\.?\s?m|h|hrs?|horas)\b\.?)?`
/** Between the parts of a date: "20 de diciembre", "Dec. 20, 2026", "20-Dec-2026". */
const joint = String.raw`(?:\.?,?\s+(?:de|del|of)\s+|\s?[-/]\s?|\.?,?\s*)`

/** The dates of a text for a page in `language`, which is whatever the page declares. */
export function datePattern(language = '') {
  let own: Iterable<string> = []
  try {
    own = language ? monthsOf(language) : []
  } catch {
    // The page can declare a language that does not exist.
  }
  // The longest first, so "dec" never ends the match of "december".
  const names = [...new Set([...common, ...own].map((name) => name.toLowerCase()))].sort(
    (a, b) => b.length - a.length,
  )
  const month = `(?<!\\p{L})(?:${names.join('|')})(?!\\p{L})`
  const day = String.raw`\d{1,2}(?:st|nd|rd|th|º|ª|er)?`
  const forms = [
    `${day}${joint}${month}(?:${joint}${year}(?!\\d))?`,
    `${month}${joint}${day}(?![\\d.,]*\\d)(?:${joint}${year}(?!\\d))?`,
    `${month}${joint}${year}(?!\\d)`,
    String.raw`\d{4}\s?[年년]\s?\d{1,2}\s?[月월](?:\s?\d{1,2}\s?[日일])?`,
    String.raw`\d{1,2}([-/.])\d{1,2}\1(?:\d{4}|\d{2})(?!\d)`,
    String.raw`\d{4}([-/.])\d{1,2}\2\d{1,2}(?:T[\d:.]+Z?)?(?!\d)`,
    time,
    String.raw`(?<![$€£¥]\s?)(?:19|20)\d{2}(?![\w/%-]|[.,:]\d)`,
  ]
  return new RegExp(String.raw`(?<![\p{L}\d.,/:-])(?:${forms.join('|')})`, 'giu')
}

export type Span = { start: number; end: number; whole: boolean }
/** Where each date is. `whole` is false for a year alone, which can also be a count. */
export const datesIn = (text: string, pattern: RegExp): Span[] =>
  [...text.matchAll(pattern)].map(({ 0: found, index }) => ({
    start: index,
    end: index + found.length,
    whole: !/^\d{4}$/.test(found),
  }))
/** A label without its dates: "UF (20 de diciembre de 2026)" is "UF". */
export const withoutDates = (label: string, pattern: RegExp) =>
  label
    .replace(pattern, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
