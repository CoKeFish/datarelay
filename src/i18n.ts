import messages from './messages.json'

export const locales = { en: 'en-US', es: 'es-CO', pt: 'pt-BR' } as const
export type Language = keyof typeof locales
export type Message = keyof typeof messages
const preference = 'datarelay.language'

export function preferredLanguage(tags: readonly string[]): Language {
  for (const tag of tags) {
    const code = tag.toLowerCase().split('-')[0]
    if (code === 'es' || code === 'pt' || code === 'en') return code
  }
  return 'en'
}

function initialLanguage() {
  if (typeof window === 'undefined') return 'en'
  let saved = ''
  try {
    saved = localStorage.getItem(preference) ?? ''
  } catch {
    // Private browsing may prevent access to storage.
  }
  return preferredLanguage([saved, ...navigator.languages, navigator.language])
}

let language: Language = initialLanguage()
const listeners = new Set<() => void>()
export const getLanguage = () => language
export const locale = () => locales[language]
export function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
export function changeLanguage(next: Language) {
  language = next
  try {
    localStorage.setItem(preference, next)
  } catch {
    // The current session can still switch languages.
  }
  listeners.forEach((notify) => notify())
}

export function t(key: Message, params?: Record<string, string | number>) {
  const text = language === 'en' ? key : messages[key][language === 'es' ? 0 : 1]
  return params ? text.replace(/\{(\w+)\}/g, (match, name) => String(params[name] ?? match)) : text
}

/** What happened, and what the person can try next. */
type Advice = [what: Message, next: Message]
const checkAddress: Message =
  'Check that the address opens in your browser without a login, and try again.'
/** What the answer of a site means, by its HTTP status. */
function adviceForStatus(code: number): Advice {
  if (code === 401 || code === 407)
    return [
      'This address asks for a login or a key (status {code}).',
      'DataRelay reads only what anyone can open without an account. Use a page that asks for no login, or a public API.',
    ]
  if (code === 451)
    return [
      'This site does not show this page where DataRelay runs, for legal reasons (status {code}).',
      'Try another site that shows the same number.',
    ]
  if (code === 403)
    return [
      'This site does not let automatic readers in (status {code}).',
      'DataRelay says that it is a program and does not get around the block. Try the public API of the site, or another page that shows the same number.',
    ]
  if (code === 429)
    return [
      'The site says it got too many requests (status {code}).',
      'Wait a few minutes and try again.',
    ]
  if (code === 404 || code === 410)
    return [
      'The site has no page at this address (status {code}).',
      'Check the address for a typo, or open the page in your browser and copy its address again.',
    ]
  if (code >= 500)
    return [
      'The site is failing right now (status {code}).',
      'The problem is on the site, not in your address. Try again in a few minutes.',
    ]
  if (!code) return ['The site did not answer.', checkAddress]
  return ['The site did not give this page (status {code}).', checkAddress]
}
/** The short sentences of the server about an address, said for whoever pasted it. */
const pasteTheEnd: Message = 'Open it in your browser and paste the address where it ends up.'
const adviceFor: Record<string, Advice> = {
  'The address redirects too many times.': [
    'This address sends the reader on to another one too many times.',
    pasteTheEnd,
  ],
  'The address redirects to one that is not public.': [
    'This address sends the reader on to one that DataRelay does not open.',
    pasteTheEnd,
  ],
  // What the page itself says when the DataRelay server is the one that fails.
  'DataRelay took too long to answer.': [
    'DataRelay took too long to answer.',
    'Try again in a moment.',
  ],
  'Could not reach DataRelay.': [
    'Could not reach DataRelay.',
    'Check your connection and try again.',
  ],
  'DataRelay is not answering right now.': [
    'DataRelay is not answering right now.',
    'Try again in a moment.',
  ],
  'The page took too long.': [
    'The page took too long to load.',
    'Try again. If it happens again, look for a lighter page with the same number.',
  ],
  'Could not read the source.': ['DataRelay could not read this address.', checkAddress],
}

/**
 * A known error in the language of the person. A failed reading also says what to try
 * next, and keeps the status of the site for whoever knows it. Use only for application
 * labels and known errors: an unknown message of a provider comes back as it is.
 */
export function explain(text: string): { what: string; next?: string } {
  const mismatch = /^Temperature mismatch: (-?[\d.]+) \/ (-?[\d.]+)$/.exec(text)
  if (mismatch)
    return {
      what: t(
        'Open-Meteo reported {first} °C and MET Norway {second} °C. The difference exceeds 3 °C.',
        { first: numberText(Number(mismatch[1])), second: numberText(Number(mismatch[2])) },
      ),
    }
  const status = /^The (?:site refused the request|address answered) with status (\d+)\.$/.exec(
    text,
  )
  // The limit depends on the memory of the server, so the server says it.
  const heavy = /^The page is larger than (\d+) MB\.$/.exec(text)
  if (heavy)
    return {
      what: t(
        'This page is too heavy to read: it has more than {n} MB, without counting pictures.',
        {
          n: heavy[1],
        },
      ),
      next: t(
        'Try a page with less on it, such as the page of one product, or the address the site loads its data from.',
      ),
    }
  const advice = status
    ? adviceForStatus(Number(status[1]))
    : Object.hasOwn(adviceFor, text)
      ? adviceFor[text]
      : undefined
  if (advice)
    return { what: t(advice[0], status ? { code: status[1] } : undefined), next: t(advice[1]) }
  if (Object.hasOwn(messages, text)) return { what: t(text as Message) }
  const rejected = 'Testnet rejected the transaction.'
  return { what: text.startsWith(rejected) ? t(rejected) + text.slice(rejected.length) : text }
}
/** The same in one line, for the places that show a single text. */
export function label(text: string) {
  const { what, next } = explain(text)
  return next ? what + ' ' + next : what
}

export function numberText(n: number, digits?: number) {
  return n.toLocaleString(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits ?? 7,
  })
}

// Accept the local decimal separator without interpreting ambiguous groups as thousands.
export const decimalInput = (value: string) => value.replace(/^(\d+),(\d{1,2})$/, '$1.$2')
