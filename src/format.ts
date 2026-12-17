import type { Feed, Log } from './engine'
import { t, locale, label, numberText } from './i18n'
import { sources, type Key } from './sources'

export const localizedValue = (key: Key, value: number) => numberText(value, sources[key].digits)
export const localizedUnits = (amount: string) =>
  Number(amount.replaceAll(',', '')).toLocaleString(locale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  })

// Only the bundled examples have a translatable name. Never translate user-provided names.
function exampleName(id: string, name: string) {
  return /^a47b0c0[0-4]$/.test(id) ? label(name) : name
}
export const displayName = (feed: Feed) => exampleName(feed.id, feed.name)

export function activityDetail(log: Log) {
  const [name, ...parts] = log.detail.split(' · ')
  const detail = parts.join(' · ')
  const group = /^composite #(\d+) · (\d+) values$/.exec(detail)
  if (group) return name + ' · ' + t('composite #{id} · {n} values', { id: group[1], n: group[2] })
  const publication = /^Feed #(\d+) · sequence (\d+)$/.exec(detail)
  if (publication)
    return (
      name + ' · ' + t('Feed #{id} · sequence {seq}', { id: publication[1], seq: publication[2] })
    )
  const last = parts.at(-1)
  if (last) {
    const money = /^([\d,.]+) (USDC|XLM)$/.exec(last)
    const reading = /^(-?\d+(?:\.\d+)?) (.*)$/.exec(last)
    if (money && ['Payment simulated', 'Paid on Testnet'].includes(log.title))
      parts[parts.length - 1] = localizedUnits(money[1]) + ' ' + money[2]
    else if (reading && ['Sample replayed', 'Web reading accepted'].includes(log.title))
      parts[parts.length - 1] = numberText(Number(reading[1])) + ' ' + reading[2]
    else parts[parts.length - 1] = label(last)
  }
  return [exampleName(log.id, name), ...parts].join(' · ')
}

export const stamp = (t: number) =>
  new Date(t).toLocaleString(locale(), {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
export const shortDate = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString(locale(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
export const relative = (time: number, now: number) => {
  const seconds = Math.floor((now - time) / 1000)
  if (seconds < 10) return t('Just now')
  const fmt = new Intl.RelativeTimeFormat(locale(), { style: 'narrow' })
  if (seconds < 60) return fmt.format(-seconds, 'second')
  if (seconds < 3600) return fmt.format(-Math.floor(seconds / 60), 'minute')
  if (seconds < 86400) return fmt.format(-Math.floor(seconds / 3600), 'hour')
  return fmt.format(-Math.floor(seconds / 86400), 'day')
}

const explorer = 'https://stellar.expert/explorer/testnet/'
export const txUrl = (hash: string) => explorer + 'tx/' + hash
export const contractUrl = (id: string) => explorer + 'contract/' + id
