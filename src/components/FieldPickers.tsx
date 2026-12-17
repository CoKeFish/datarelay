import { t, label as translate, numberText } from '../i18n'
import { useState } from 'react'
import { ArrowRight, RefreshCw, Sparkles } from 'lucide-react'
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
  change,
  ask,
}: {
  found: Inspection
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
        <small>{t('{n} of {max} selected', { n: selected.length, max: maxFields })}</small>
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
              disabled={!selected.includes(i) && selected.length >= maxFields}
              onChange={(e) => change(toggle(selected, i, e.target.checked))}
            />
            <code>{label}</code>
            <strong>{numberText(value)}</strong>
          </label>
        ))}
        {!rows.length && <p className="hint">{t('No matching numbers.')}</p>}
      </div>
      <p className="hint">
        {t('One oracle per selected number, with up to six decimal places.')}
        {total > candidates.length &&
          ' ' + t('Showing the first {n} of {total}.', { n: candidates.length, total })}
      </p>
    </>
  )
}

export function PresetFields({
  url,
  matched,
  fields,
  change,
  open,
  readAnyway,
}: {
  url: string
  matched: Key[]
  fields: Key[]
  change: (fields: Key[]) => void
  open: (url: string) => void
  readAnyway: () => void
}) {
  return (
    <>
      <div className="small-title">{t('Supported sources')}</div>
      <div className="options">
        {keys
          .filter((k) => presetNames[k])
          .map((k) => (
            <button
              key={k}
              type="button"
              className={matched.includes(k) ? 'picked' : ''}
              onClick={() => open(sources[k].url)}
            >
              <Mark k={k} />
              {translate(presetNames[k]!)}
            </button>
          ))}
      </div>
      {matched.length > 0 && (
        <>
          <div className="small-title">{t('Data to extract')}</div>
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
        </>
      )}
      {url.trim() && !matched.length && (
        <button type="button" className="flat switch-api" onClick={readAnyway}>
          {t('Find the numbers of this address')} <ArrowRight />
        </button>
      )}
    </>
  )
}
