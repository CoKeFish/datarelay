import messages from './messages.json'

export const locales = { en: 'en-US', es: 'es-CO', pt: 'pt-BR' } as const
export type Language = keyof typeof locales
type Message = keyof typeof messages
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

// Use only for application labels and known errors. Preserve unknown provider messages verbatim.
export function label(text: string) {
  if (Object.hasOwn(messages, text)) return t(text as Message)
  const rejected = 'Testnet rejected the transaction.'
  if (text.startsWith(rejected)) return t(rejected) + text.slice(rejected.length)
  const blocked = /^The site refused the request with status (\d+)\.$/.exec(text)
  if (blocked) return t('The site refused the request with status {code}.', { code: blocked[1] })
  const status = /^The address answered with status (\d+)\.$/.exec(text)
  return status ? t('The address answered with status {code}.', { code: status[1] }) : text
}

export function numberText(n: number, digits?: number) {
  return n.toLocaleString(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits ?? 7,
  })
}

// Accept the local decimal separator without interpreting ambiguous groups as thousands.
export const decimalInput = (value: string) => value.replace(/^(\d+),(\d{1,2})$/, '$1.$2')
