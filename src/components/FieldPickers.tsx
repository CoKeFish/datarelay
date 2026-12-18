import { t, label as translate, numberText } from '../i18n'
import { useMemo, useRef, useState } from 'react'
import { AppWindow, ArrowRight, RefreshCw, Sparkles } from 'lucide-react'
import type { Inspection, Suggestion } from '../recipe'
import { rankFields } from '../suggestions'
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

type Ask = (request: string) => Promise<Suggestion | null>
export function FoundNumbers({
  found,
  selected,
  kept,
  change,
  ask,
  query,
  setQuery,
}: {
  found: Inspection
  selected: number[]
  kept: number
  change: (selected: number[], hint?: Suggestion) => void
  ask?: Ask
  query: string
  setQuery: (value: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [match, setMatch] = useState<Suggestion>()
  const list = useRef<HTMLDivElement>(null)
  const { candidates, total, guidance } = found
  const fields = useMemo(
    () => guidance?.fields ?? candidates.map((c) => ({ name: c.label, detail: '' })),
    [guidance, candidates],
  )
  const results = useMemo(() => rankFields(candidates, fields, query), [candidates, fields, query])
  const first =
    guidance && guidance.request === query.trim() ? guidance.suggestions : results.slice(0, 3)
  const ordered = match ? [match.index, ...results.filter((i) => i !== match.index)] : results
  const indices = expanded ? ordered : match ? ordered.slice(0, 3) : first
  const hidden = selected.filter((i) => !indices.includes(i))
  const full = kept + selected.length >= maxFields
  function update(text: string) {
    setQuery(text)
    setExpanded(false)
    setNote('')
    setMatch(undefined)
    list.current?.scrollTo(0, 0)
  }
  async function choose(askAgent: Ask) {
    setAsking(true)
    setNote('')
    try {
      const answer = await askAgent(query)
      if (!answer) return setNote(t('The agent found no match. Pick the number yourself.'))
      setMatch(answer)
      setExpanded(false)
      list.current?.scrollTo(0, 0)
    } catch (e) {
      setNote(e instanceof Error ? translate(e.message) : t('The agent did not answer.'))
    } finally {
      setAsking(false)
    }
  }
  return (
    <>
      {(candidates.length > 3 || ask || query) && (
        <div className="find-row">
          <input
            type="search"
            aria-label={t('What do you want to track?')}
            maxLength={300}
            value={query}
            disabled={asking}
            placeholder={t('What do you want to track?')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (ask && query.trim()) void choose(ask)
              }
            }}
            onChange={(e) => update(e.target.value)}
          />
          {ask && query.trim() && (
            <button type="button" disabled={asking} onClick={() => void choose(ask)}>
              {asking ? <RefreshCw className="spin" /> : <Sparkles />}
              {t('Ask AI')}
            </button>
          )}
        </div>
      )}
      {note && (
        <p className="hint" role="status">
          {note}
        </p>
      )}
      <div className="between picker-title" aria-live="polite">
        <strong>{expanded || query.trim() ? t('Matches') : t('Suggested data')}</strong>
        <small>
          {t('{n} selected · max {max}', { n: kept + selected.length, max: maxFields })}
        </small>
      </div>
      {hidden.length > 0 && (
        <div className="chosen-fields">
          {hidden.map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => change(toggle(selected, i, false))}
              aria-label={t('Remove {name}', { name: fields[i].name })}
            >
              {fields[i].name}
              {candidates[i].locator.kind === 'offer' ? ' · ' + fields[i].detail : ''} ·{' '}
              {numberText(candidates[i].value)} ×
            </button>
          ))}
        </div>
      )}
      <div className={'field-pick suggested-fields' + (expanded ? ' expanded' : '')} ref={list}>
        {indices.map((i) => {
          const { name, detail } = fields[i]
          const { unit, value, label } = candidates[i]
          const picked = selected.includes(i)
          return (
            <label key={i} className="check-label" title={label}>
              <input
                type="checkbox"
                checked={picked}
                disabled={!picked && full}
                onChange={(e) =>
                  change(
                    toggle(selected, i, e.target.checked),
                    match?.index === i ? match : undefined,
                  )
                }
              />
              <span className="field-description">
                <b>
                  {match?.index === i ? t('AI suggestion') + ' · ' + (match.name || name) : name}
                </b>
                {detail && <small>{detail}</small>}
                {expanded && label !== name && <code>{label}</code>}
              </span>
              <strong>
                {numberText(value)}
                {unit && (unit === '%' ? '%' : ' ' + unit)}
              </strong>
            </label>
          )
        })}
        {!indices.length && <p className="hint">{t('No matching numbers.')}</p>}
      </div>
      {(ordered.length > 3 || query.trim()) && (
        <div className="between field-tools">
          {ordered.length > 3 && (
            <button
              className="flat"
              type="button"
              aria-expanded={expanded}
              onClick={() => {
                setExpanded(!expanded)
                list.current?.scrollTo(0, 0)
              }}
            >
              {expanded ? t('Show fewer') : t('See all ({n})', { n: ordered.length })}
            </button>
          )}
          {query.trim() && (
            <button className="flat" type="button" onClick={() => update('')}>
              {t('Clear search')}
            </button>
          )}
        </div>
      )}
      {expanded && total > candidates.length && (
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
