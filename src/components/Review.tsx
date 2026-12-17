import { useState } from 'react'
import { ArrowLeft, Check, ShieldCheck } from 'lucide-react'
import { makeFeed, meta, type Feed } from '../engine'
import type { Origin } from '../rule'
import { periods, type Reading } from '../sources'
import { Evidence, Val } from './ui'

export type Draft = { origin: Origin; reading: Reading; name: string }

function DraftRow({ draft, edit }: { draft: Draft; edit: (patch: Partial<Draft>) => void }) {
  const { origin, reading, name } = draft
  const info = meta(origin)
  return (
    <div className="review-row">
      <div className="metric between">
        <div>
          <div className="small-title">{info.field}</div>
          <Val k={origin.key} n={reading.value} unit={info.unit} />
        </div>
        <span className="passed">
          <ShieldCheck />
          Checks passed
        </span>
      </div>
      {origin.key === 'api' ? (
        <small>
          {info.org} · {reading.sample ? 'Sample' : 'API response'}
        </small>
      ) : (
        <Evidence k={origin.key} r={reading} />
      )}
      <div className={origin.key === 'api' ? 'two-field' : ''}>
        <label>
          Oracle name
          <input
            maxLength={50}
            required
            value={name}
            onChange={(e) => edit({ name: e.target.value })}
          />
        </label>
        {origin.key === 'api' && (
          <label>
            Unit (optional)
            <input
              maxLength={10}
              placeholder="USD, %, °C"
              value={origin.api.unit}
              onChange={(e) =>
                edit({ origin: { key: 'api', api: { ...origin.api, unit: e.target.value } } })
              }
            />
          </label>
        )}
      </div>
    </div>
  )
}
function hint(valid: boolean, sample: boolean) {
  if (!valid) return 'Give each oracle a distinct name.'
  if (sample) return 'Samples replay the same example and stay in this browser.'
  return 'Scheduled checks run while this dashboard is open. Publish to Testnet from the next screen.'
}

export function Review({
  initial,
  minutes,
  back,
  add,
}: {
  initial: Draft[]
  minutes: number
  back: () => void
  add: (feeds: Feed[]) => void
}) {
  const [drafts, setDrafts] = useState(initial)
  const [frequency, setFrequency] = useState(minutes)
  const names = drafts.map((d) => d.name.trim())
  const valid = names.every(Boolean) && new Set(names).size === names.length
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) add(drafts.map((d, i) => makeFeed(d.origin, names[i], frequency, d.reading)))
      }}
    >
      {drafts.map((draft, i) => (
        <DraftRow
          key={i}
          draft={draft}
          edit={(patch) =>
            setDrafts((rows) => rows.map((row, n) => (n === i ? { ...row, ...patch } : row)))
          }
        />
      ))}
      <label>
        Refresh every
        <select value={frequency} onChange={(e) => setFrequency(Number(e.target.value))}>
          {Object.entries(periods).map(([value, name]) => (
            <option key={value} value={value}>
              {name === 'hour' ? '1 hour' : name === 'day' ? '24 hours' : name}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">{hint(valid, drafts[0].reading.sample)}</p>
      <div className="actions">
        <button type="button" onClick={back}>
          <ArrowLeft />
          Back
        </button>
        <button className="primary" disabled={!valid}>
          <Check />
          {drafts.length === 1 ? 'Approve & create' : 'Create ' + drafts.length + ' oracles'}
        </button>
      </div>
    </form>
  )
}
