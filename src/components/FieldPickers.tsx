import { t, label as translate, numberText } from '../i18n'
import { useState } from 'react'
import { AppWindow, ArrowRight, RefreshCw, Sparkles } from 'lucide-react'
import type { Inspection } from '../recipe'
import { keys, sources, type Key } from '../sources'
import { Mark } from './ui'

const maxFields = 8
const presetNames: Partial<Record<Key, string>> = {
  container: 'Freight',
  diesel: 'Fuel',
  eur: 'FX',
  xlm: 'Crypto',
  temp: 'Weather',
}
const toggle = <T,>(list: T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((v) => v !== item)

type Ask = (request: string) => Promise<number | null>

export function FoundNumbers({
  found,
  selected,
  kept,
  change,
  ask,
}: {
  found: Inspection
  kept: number
  selected: number[]
  change: (selected: number[]) => void
  /** Present when the server has an agent that can choose from a description. */
  ask?: Ask
}) {
  const [query, setQuery] = useState('')
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const { candidates, total } = found
  const words = query.toLowerCase()
  const rows = candidates
    .map((candidate, i) => ({ ...candidate, i }))
    .filter((row) => (row.label + ' ' + row.evidence).toLowerCase().includes(words))
  async function choose(askAgent: Ask) {
    setAsking(true)
    setNote('')
    try {
      const index = await askAgent(query)
      if (index === null) return setNote(t('The agent found no match. Pick the number yourself.'))
      change([index])
      setQuery('')
      setNote(t('The agent selected one number. Check it before you continue.'))
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('The agent did not answer.'))
    } finally {
      setAsking(false)
    }
  }
  return (
    <>
      <div className="between picker-title">
        <strong>{found.title || t('Numbers found')}</strong>
        <small>
          {t('{n} selected · max {max}', { n: kept + selected.length, max: maxFields })}
        </small>
      </div>
      {(candidates.length > 6 || ask) && (
        <div className="find-row">
          <input
            type="search"
            aria-label={ask ? t('Find or describe a number') : t('Find a number')}
            placeholder={ask ? t('Find or describe the number you need...') : t('Find a number...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {ask && (
            <button type="button" disabled={asking || !query.trim()} onClick={() => choose(ask)}>
              {asking ? <RefreshCw className="spin" /> : <Sparkles />}
              {t('Ask the agent')}
            </button>
          )}
        </div>
      )}
      {note && (
        <p className="hint" role="status">
          {translate(note)}
        </p>
      )}
      <div className="field-pick">
        {rows.map(({ i, label, value }) => (
          <label className="check-label" key={i}>
            <input
              type="checkbox"
              checked={selected.includes(i)}
              disabled={!selected.includes(i) && kept + selected.length >= maxFields}
              onChange={(e) => change(toggle(selected, i, e.target.checked))}
            />
            <code>{label}</code>
            <strong>{numberText(value)}</strong>
          </label>
        ))}
        {!rows.length && <p className="hint">{t('No matching numbers.')}</p>}
      </div>
      {total > candidates.length && (
        <p className="hint">
          {t('Showing the first {n} of {total}.', { n: candidates.length, total })}
        </p>
      )}
    </>
  )
}

function shortAddress(address: string) {
  const { hostname, pathname, search } = new URL(address)
  const path = pathname.length > 44 ? '…' + pathname.slice(-43) : pathname
  return hostname + path + (search ? '?…' : '')
}
/** What only a browser can show: the page as its scripts draw it, and the data it loads. */
export function PageSources({
  found,
  canBrowse,
  browse,
  use,
}: {
  found: Inspection
  canBrowse: boolean
  browse: () => void
  use: (address: string) => void
}) {
  const data = found.data ?? []
  const isData = found.candidates[0]?.locator.kind === 'json'
  return (
    <>
      {found.via && (
        <p className="hint" role="status">
          {t(
            'Opened in a browser, because this page draws its numbers with scripts. Every refresh opens it the same way.',
          )}
        </p>
      )}
      {data.length > 0 && (
        <>
          <details className="flow-more" open={!found.candidates.length}>
            <summary>{t('Data this page loads')}</summary>
            <div className="data-list">
              {data.map(({ url, numbers }) => (
                <button type="button" key={url} title={url} onClick={() => use(url)}>
                  <code>{shortAddress(url)}</code>
                  <small>{t('{n} numbers', { n: numbers })}</small>
                  <ArrowRight />
                </button>
              ))}
            </div>
            <p className="hint">
              {t(
                'A table that shows a few rows at a time gets all of them from one of these addresses. Reading the address gives every row, and needs no browser afterwards.',
              )}
            </p>
          </details>
        </>
      )}
      {canBrowse && !found.via && !isData && (
        <button type="button" className="flat switch-api" onClick={browse}>
          <AppWindow />
          {t('Open this page in a browser')}
        </button>
      )}
    </>
  )
}

export function PresetFields({ open }: { open: (url: string) => void }) {
  return (
    <>
      <div className="small-title">{t('Or try a source')}</div>
      <div className="options">
        {keys
          .filter((k) => presetNames[k])
          .map((k) => (
            <button key={k} type="button" onClick={() => open(sources[k].url)}>
              <Mark k={k} />
              {translate(presetNames[k]!)}
            </button>
          ))}
      </div>
    </>
  )
}
export function PresetChoices({
  matched,
  fields,
  change,
}: {
  matched: Key[]
  fields: Key[]
  change: (fields: Key[]) => void
}) {
  return (
    <div className="field-pick">
      {matched.map((k) => (
        <label className="check-label" key={k}>
          <input
            type="checkbox"
            checked={fields.includes(k)}
            onChange={(e) => change(toggle(fields, k, e.target.checked))}
          />
          {translate(sources[k].field)} ({sources[k].unit})
        </label>
      ))}
    </div>
  )
}
