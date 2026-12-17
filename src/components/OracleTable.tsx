import { useState } from 'react'
import { ChevronDown, ChevronRight, Clock3, Layers3, Search, SlidersHorizontal } from 'lucide-react'
import { meta, type Feed } from '../engine'
import { relative, stamp } from '../format'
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
          <strong>{feed.name}</strong>
          <small>
            {host(feed)}
            {!reading.sample && <em>{feed.chain ? 'Testnet' : 'Web'}</em>}
            {feed.group && <em>{feed.group.name}</em>}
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
          <small>First reading</small>
        )}
      </span>
      <span>
        <Clock3 size={15} />
        Every {intervalName(feed.interval)}
      </span>
      <span title={stamp(reading.time)}>{busy ? 'Checking…' : relative(reading.time, now)}</span>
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
      [f.name, host(f), meta(f).org, meta(f).field].join(' ').toLowerCase().includes(words),
  )
  return (
    <>
      <div className="toolbar">
        <h2>
          My oracles <span className="count">{feeds.length}</span>
        </h2>
        <div className="tools">
          <div className="input-wrap">
            <Search />
            <input
              type="search"
              placeholder="Search oracles..."
              aria-label="Search oracles"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="filter">
            <SlidersHorizontal />
            {filter === 'All' ? 'Filter' : filter}
            <ChevronDown size={14} />
            <select
              aria-label="Filter by status"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {['All', 'Active', 'Paused', 'Blocked'].map((s) => (
                <option key={s} value={s}>
                  {s === 'All' ? 'All statuses' : s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <div className="table">
        <div className="row headings">
          {['Oracle', 'Status', 'Latest value', 'Trend', 'Frequency', 'Updated', ''].map((h) => (
            <span key={h}>{h}</span>
          ))}
        </div>
        {list.map((f) => (
          <Row key={f.id} feed={f} busy={busy.includes(f.id)} now={now} open={() => open(f)} />
        ))}
        {!list.length && (
          <div className="empty">
            <Layers3 />
            {feeds.length ? 'No oracles match your search.' : 'Create your first oracle above.'}
            {feeds.length > 0 && (
              <button
                onClick={() => {
                  setFilter('All')
                  setQuery('')
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
