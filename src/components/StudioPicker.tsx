import { useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { getLanguage, label, t } from '../i18n'
import { displayName, stamp } from '../format'
import type { Feed } from '../engine'
import { registryId } from '../chain'
import { describeListed, type Listed } from '../directory'
import { example, validId, studioSearchKey } from '../studio'

export function exchange(host: string) {
  if (host === 'api.coinbase.com') return 'Coinbase'
  if (host === 'www.bitstamp.net') return 'Bitstamp'
}

export function describeSource(row: Listed) {
  const info = describeListed(row, getLanguage())
  // A custom rule may reuse a preset category without using the preset website.
  if (row.category !== 'web' && info.url !== row.source)
    return { title: row.category, host: row.source, url: '' }
  return info
}

type Choice = { title: string; host: string; details?: string; owner?: string }
function choices(feeds: Feed[], directory: Listed[]) {
  const all = new Map<string, Choice>()
  all.set(example.id, { title: 'XLM / USD', host: 'api.coinbase.com' })
  for (const row of directory) {
    const info = describeSource(row)
    all.set(String(row.id), {
      title: label(info.title),
      host: info.host,
      details: [
        row.at ? stamp(row.at * 1000) : t('No current reading on Testnet'),
        t('Sequence') + ' ' + row.seq,
      ].join(' · '),
      owner: row.owner.slice(0, 5) + '…' + row.owner.slice(-4),
    })
  }
  for (const f of feeds)
    if (f.chain?.registry === registryId && !all.has(f.chain.id))
      all.set(f.chain.id, { title: displayName(f), host: '' })
  return all
}
function summary({ title, host }: { title: string; host: string }) {
  const provider = exchange(host)
  return [provider ? title.replace(/ · (amount|last|price)$/, '') : title, provider ?? host]
    .filter(Boolean)
    .join(' · ')
}
type Props = {
  feeds: Feed[]
  directory: Listed[]
  id: string
  pending: boolean
  open: (id: string) => void
}
export function StudioPicker({ feeds, directory, id, pending, open }: Props) {
  const [query, setQuery] = useState('')
  const [show, toggle] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useId()
  const all = useMemo(() => choices(feeds, directory), [feeds, directory])
  const term = query.trim().replace(/^#/, '')
  const search = studioSearchKey(term)
  const found = show
    ? [...all].filter(([key, name]) =>
        [key, name.title, name.host].some((part) => studioSearchKey(part).includes(search)),
      )
    : []
  if (validId(term)) {
    const index = found.findIndex(([key]) => key === term)
    if (index >= 0) found.splice(index, 1)
    found.unshift([term, all.get(term) ?? { title: t('Open by ID'), host: '' }])
  }
  const current = summary(all.get(id) ?? { title: t('Oracle'), host: '' })
  function close() {
    toggle(false)
    trigger.current?.focus()
  }
  function choose(key: string) {
    close()
    // Opening a feed starts a personal policy. Reselecting it must keep the current owner.
    if (key !== id) open(key)
  }
  return (
    <div
      className="studio-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && show) {
          e.preventDefault()
          close()
        }
        if (show && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>('input, .studio-results button'),
          )
          const next = items.indexOf(e.target as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)
          e.preventDefault()
          items[(next + items.length) % items.length]?.focus()
        }
      }}
    >
      <button
        ref={trigger}
        className="studio-current"
        aria-expanded={show}
        aria-controls={show ? list : undefined}
        aria-label={t('Search oracles') + ' · #' + id + ' ' + current}
        disabled={pending}
        onClick={() => {
          setQuery('')
          toggle(!show)
        }}
      >
        <Search />
        <span>
          #{id} · {current}
        </span>
        <ChevronDown />
      </button>
      {show && (
        <div className="studio-menu" id={list}>
          <input
            autoFocus
            type="search"
            aria-label={t('Search by name, site or ID')}
            placeholder={t('Search by name, site or ID')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && found.length && !e.nativeEvent.isComposing) {
                // Focus returns to the trigger. Do not activate it with the same Enter.
                e.preventDefault()
                choose(found[0][0])
              }
            }}
          />
          <div className="studio-results">
            {!found.length && <p>{t('No matches. Try an oracle ID.')}</p>}
            {found.map(([key, title]) => (
              <button
                key={key}
                type="button"
                aria-current={key === id ? true : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(key)}
              >
                <b>#{key}</b>
                <span>
                  {summary(title)}
                  {title.details && (
                    <small>
                      {title.details} · <bdi>{title.owner}</bdi>
                    </small>
                  )}
                </span>
                {key === id && <Check />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
