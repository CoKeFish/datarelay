import { t, label } from '../i18n'
import { useState } from 'react'
import { ChevronDown, ChevronRight, Clock3, Layers3, Search, SlidersHorizontal } from 'lucide-react'
import { meta, onChain, type Feed } from '../engine'
import { relative, stamp, displayName } from '../format'
import { Chart } from '../Relay'
import { intervalName } from '../sources'
import { host } from '../useWorkspace'
import { badge, Mark, Status, Val } from './ui'

type RowProps = { feed: Feed; busy: boolean; now: number; open: () => void }
function Row({ feed, busy, now, open }: RowProps) {
  const reading = feed.readings[0]
  const info = meta(feed)
  return (
    <button className="row" onClick={open}>
      <span className="identity">
        <Mark k={feed.key} />
        <span>
          <strong>{displayName(feed)}</strong>
          <small>
            {reading.sample
              ? t('Sample') + ' · '
              : onChain(feed)
                ? '#' + feed.chain?.id + ' · '
                : ''}
            {host(feed)}
          </small>
        </span>
      </span>
      <span>
        <Status feed={feed} />
      </span>
      <Val unit={info.unit} k={feed.key} n={reading.value} />
      <span>
        {feed.points.length > 1 ? (
          <Chart points={feed.points} color={feed.paused ? '#8692a0' : info.color} />
        ) : (
          <small>{t('First reading')}</small>
        )}
      </span>
      <span>
        <Clock3 size={15} />
        {t('Every')} {intervalName(feed.interval)}
      </span>
      <span title={stamp(reading.time)}>{busy ? t('Checking…') : relative(reading.time, now)}</span>
      <ChevronRight size={17} />
    </button>
  )
}

export function OracleTable({
  feeds,
  busy,
  now,
  open,
}: {
  feeds: Feed[]
  busy: string[]
  now: number
  open: (feed: Feed) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const words = query.trim().toLowerCase()
  const list = feeds.filter(
    (f) =>
      (filter === 'All' || badge(f) === filter) &&
      [
        displayName(f),
        f.name,
        f.group?.name,
        f.group?.id,
        f.chain?.group,
        f.chain?.id,
        host(f),
        meta(f).org,
        meta(f).field,
        label(meta(f).field),
      ]
        .join(' ')
        .toLowerCase()
        .includes(words),
  )
  const grouped = new Map<string, Feed[]>()
  for (const feed of list) {
    const id = feed.group ? 'group-' + feed.group.id : feed.id
    const rows = grouped.get(id) ?? []
    rows.push(feed)
    grouped.set(id, rows)
  }
  const count = new Set(feeds.map((f) => (f.group ? 'group-' + f.group.id : f.id))).size
  return (
    <>
      <div className="toolbar">
        <h2>
          {t('My oracles')} <span className="count">{count}</span>
        </h2>
        {feeds.length > 0 && (
          <div className="tools">
            <div className="input-wrap">
              <Search />
              <input
                type="search"
                placeholder={t('Search oracles...')}
                aria-label={t('Search oracles')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="filter">
              <SlidersHorizontal />
              {filter === 'All' ? t('Filter') : label(filter)}
              <ChevronDown size={14} />
              <select
                aria-label={t('Filter by status')}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                {['All', 'Active', 'Pending', 'Paused', 'Blocked'].map((s) => (
                  <option key={s} value={s}>
                    {s === 'All' ? t('All statuses') : label(s)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
      <div className="table">
        {feeds.length > 0 && (
          <div className="row headings">
            {['Oracle', 'Status', 'Latest value', 'Trend', 'Frequency', 'Updated', ''].map((h) => (
              <span key={h}>{label(h)}</span>
            ))}
          </div>
        )}
        {[...grouped].map(([id, rows]) => {
          const members = rows.map((f) => (
            <Row key={f.id} feed={f} busy={busy.includes(f.id)} now={now} open={() => open(f)} />
          ))
          const group = rows[0].group
          if (!group) return members
          return (
            <details key={id} className="group-rows" open>
              <summary>
                {group.name} · {t('{n} values', { n: rows.length })}
              </summary>
              {members}
            </details>
          )
        })}
        {!list.length && (
          <div className="empty">
            <Layers3 />
            {t(feeds.length ? 'No oracles match your search.' : 'Create your first oracle above.')}
            {feeds.length > 0 && (
              <button
                onClick={() => {
                  setFilter('All')
                  setQuery('')
                }}
              >
                {t('Clear filters')}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
