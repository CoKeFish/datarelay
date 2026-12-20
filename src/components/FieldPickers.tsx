import { t, label as translate, numberText } from '../i18n'
import { useMemo, useRef, useState } from 'react'
import { AppWindow, ArrowRight, RefreshCw, Sparkles, Table2 } from 'lucide-react'
import { divided, type DataList, type Inspection, type Suggestion } from '../recipe'
import { most, rankFields, suggest } from '../suggestions'
import { keys, sources, type Key } from '../sources'
import { Mark } from './ui'

const maxFields = most
const presetNames: Partial<Record<Key, string>> = {
  container: 'Freight',
  diesel: 'Fuel',
  eur: 'FX',
  xlm: 'Crypto',
  temp: 'Weather',
}
const toggle = <T,>(list: T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((v) => v !== item)

/** What the agent finds relevant: numbers with their recipe, and lists by their place. */
export type Relevance = { numbers: Suggestion[]; lists: number[] }
type Ask = (request: string) => Promise<Suggestion | null>
/** A long table shows this many rows until it is opened. */
const preview = 3
export function FoundNumbers({
  found,
  relevance,
  selected,
  kept,
  change,
  ask,
  query,
  setQuery,
}: {
  found: Inspection
  /** Without it, the rules choose what to show. */
  relevance?: Relevance
  selected: number[]
  kept: number
  change: (selected: number[], hint?: Suggestion) => void
  ask?: Ask
  query: string
  setQuery: (value: string) => void
}) {
  // Every number of the page, for when the one wanted is not among the suggestions.
  const [advanced, setAdvanced] = useState(false)
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [match, setMatch] = useState<Suggestion>()
  const [open, setOpen] = useState<number[]>([])
  const [allLists, setAllLists] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const { candidates, total, guidance } = found
  const fields = useMemo(
    () => guidance?.fields ?? candidates.map((c) => ({ name: c.label, detail: '' })),
    [guidance, candidates],
  )
  const lists = useMemo(() => {
    const all = guidance?.lists ?? []
    const first = relevance?.lists ?? []
    return [...first.map((i) => all[i]), ...all.filter((_, i) => !first.includes(i))]
  }, [guidance, relevance])
  const searching = Boolean(query.trim())
  const { title } = found
  const results = useMemo(
    () => rankFields(candidates, fields, query, title),
    [candidates, fields, query, title],
  )
  const suggestions = useMemo(
    () => suggest(candidates, fields, lists, query, title),
    [candidates, fields, lists, query, title],
  )
  const inLists = useMemo(() => new Set(lists.flatMap((group) => group.rows)), [lists])
  const plain = !searching && !advanced && !match
  const chosen = plain ? (relevance?.numbers ?? []) : []
  const others = relevance ? [] : suggestions.filter((i) => !inLists.has(i))
  // Nothing stands out: show every number instead of guessing.
  const nothing = plain && !lists.length && !others.length && !chosen.length
  const everything = advanced || nothing
  const firstLists = relevance ? Math.min(relevance.lists.length, preview) : preview
  const shownLists = plain && !nothing ? (allLists ? lists : lists.slice(0, firstLists)) : []
  // Without a search the full list follows the page, so a number is where the eye expects it.
  const all = searching ? results : candidates.map((_, i) => i)
  const ranked = everything ? all : searching ? suggestions : others
  const indices = match ? [match.index, ...ranked.filter((i) => i !== match.index)] : ranked
  const rowsOf = (group: DataList, k: number) =>
    open.includes(k) || group.rows.length <= preview + 1 ? group.rows : group.rows.slice(0, preview)
  const visible = new Set([
    ...indices,
    ...chosen.map(({ index }) => index),
    ...shownLists.flatMap(rowsOf),
  ])
  const showRest = indices.length > 0 || (!shownLists.length && !chosen.length)
  const hidden = selected.filter((i) => !visible.has(i))
  const free = maxFields - kept - selected.length
  function update(text: string) {
    setQuery(text)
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
      setAdvanced(false)
      list.current?.scrollTo(0, 0)
    } catch (e) {
      setNote(e instanceof Error ? translate(e.message) : t('The agent did not answer.'))
    } finally {
      setAsking(false)
    }
  }
  const count = (
    <small>{t('{n} selected · max {max}', { n: kept + selected.length, max: maxFields })}</small>
  )
  function row(i: number, name: string, detail: string, where: boolean, recipe?: Suggestion) {
    const { label } = candidates[i]
    const unit = recipe?.unit || candidates[i].unit
    const value = (recipe && divided(candidates[i].value, recipe.divide)) ?? candidates[i].value
    const picked = selected.includes(i)
    return (
      <label key={i} className="check-label" title={label}>
        <input
          type="checkbox"
          checked={picked}
          disabled={!picked && free <= 0}
          onChange={(e) =>
            change(toggle(selected, i, e.target.checked), match?.index === i ? match : undefined)
          }
        />
        <span className="field-description">
          <b>{match?.index === i ? t('AI suggestion') + ' · ' + (match.name || name) : name}</b>
          {detail && <small>{detail}</small>}
          {where && label !== name && label !== name + ' · ' + detail && <code>{label}</code>}
        </span>
        <strong>
          {numberText(value)}
          {unit && (unit === '%' ? '%' : ' ' + unit)}
        </strong>
      </label>
    )
  }
  const heading = everything
    ? searching
      ? t('Matches')
      : t('All numbers on this page')
    : searching || match
      ? t('Matches')
      : shownLists.length
        ? t('Other data on this page')
        : t('Suggested data')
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
      {nothing && (
        <p className="hint" role="status">
          {t('No number stands out on this page. Pick from the full list.')}
        </p>
      )}
      {chosen.length > 0 && (
        <>
          <div className="between picker-title by-agent-title" aria-live="polite">
            <strong>
              <Sparkles size={16} /> {t('Chosen by AI')}
            </strong>
            {count}
          </div>
          <div className="field-pick suggested-fields">
            {chosen.map((one) =>
              row(
                one.index,
                one.name || fields[one.index].name,
                fields[one.index].name,
                false,
                one,
              ),
            )}
          </div>
        </>
      )}
      {plain && !nothing && lists.length > 0 && (
        <>
          {shownLists.length > 0 && (
            <div className="between picker-title" aria-live="polite">
              <strong>{t('Tables and lists')}</strong>
              {!chosen.length && count}
            </div>
          )}
          {shownLists.map((group, k) => {
            const rows = rowsOf(group, k)
            const missing = group.rows.filter((i) => !selected.includes(i))
            const isOpen = open.includes(k)
            return (
              <div className="list-block" key={k}>
                <div className="between list-head">
                  <span className="list-name">
                    <Table2 size={16} />
                    <span className="field-description">
                      <b>{group.name || t('List')}</b>
                      <small>
                        {[group.column, t('{n} rows', { n: group.rows.length })]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                  </span>
                  {!missing.length ? (
                    <button
                      type="button"
                      className="flat"
                      onClick={() => change(selected.filter((i) => !group.rows.includes(i)))}
                    >
                      {t('Clear')}
                    </button>
                  ) : missing.length <= free ? (
                    <button
                      type="button"
                      className="flat"
                      onClick={() => change([...selected, ...missing])}
                    >
                      {t('Select all')}
                    </button>
                  ) : (
                    <small>{t('One oracle holds up to {max} values', { max: maxFields })}</small>
                  )}
                </div>
                <div className={'field-pick suggested-fields' + (isOpen ? ' expanded' : '')}>
                  {rows.map((i) => row(i, group.labels[group.rows.indexOf(i)], '', false))}
                </div>
                {group.rows.length > preview + 1 && (
                  <button
                    type="button"
                    className="flat"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(toggle(open, k, !isOpen))}
                  >
                    {isOpen ? t('Show fewer') : t('Show all {n} rows', { n: group.rows.length })}
                  </button>
                )}
              </div>
            )
          })}
          {lists.length > firstLists && (
            <button
              type="button"
              className="flat"
              aria-expanded={allLists}
              onClick={() => setAllLists(!allLists)}
            >
              {allLists ? t('Show fewer') : t('Show all {n} tables and lists', { n: lists.length })}
            </button>
          )}
        </>
      )}
      {showRest && (
        <div className="between picker-title" aria-live="polite">
          <strong>{heading}</strong>
          {!shownLists.length && !chosen.length && count}
        </div>
      )}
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
      {showRest && (
        <div
          className={'field-pick suggested-fields' + (everything ? ' expanded every' : '')}
          ref={list}
        >
          {indices.map((i) => row(i, fields[i].name, fields[i].detail, everything))}
          {!indices.length && <p className="hint">{t('No matching numbers.')}</p>}
        </div>
      )}
      {everything && !nothing && (
        <p className="hint">
          {t(
            'Every number found, in the order of the page, with where it is. Search to narrow it.',
          )}
        </p>
      )}
      <div className="between field-tools">
        {advanced ? (
          <button
            className="flat"
            type="button"
            onClick={() => {
              setAdvanced(false)
              list.current?.scrollTo(0, 0)
            }}
          >
            {searching ? t('Show fewer') : t('Back to suggestions')}
          </button>
        ) : (
          !nothing &&
          all.length > indices.length && (
            <button className="flat" type="button" onClick={() => setAdvanced(true)}>
              {searching
                ? t('See all ({n})', { n: all.length })
                : t('Not here? See all {n} numbers', { n: all.length })}
            </button>
          )
        )}
        {searching && (
          <button className="flat" type="button" onClick={() => update('')}>
            {t('Clear search')}
          </button>
        )}
      </div>
      {everything && total > candidates.length && (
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
      {found.keyed && (
        <p className="hint" role="status">
          {t(
            'Read with a key that this server keeps. The key is not part of the oracle, so another server needs its own to repeat the reading.',
          )}
        </p>
      )}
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
