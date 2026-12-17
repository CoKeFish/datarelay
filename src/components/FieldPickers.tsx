import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { pathText, type Candidate } from '../api'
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

export function ApiFields({
  candidates,
  selected,
  change,
}: {
  candidates: Candidate[]
  selected: number[]
  change: (selected: number[]) => void
}) {
  const [query, setQuery] = useState('')
  const words = query.toLowerCase()
  const rows = candidates
    .map((candidate, i) => ({ i, path: pathText(candidate.api.path), value: candidate.value }))
    .filter((row) => row.path.toLowerCase().includes(words))
  return (
    <>
      <div className="between picker-title">
        <strong>Numeric fields</strong>
        <small>
          {selected.length} of {maxFields} selected
        </small>
      </div>
      {candidates.length > 6 && (
        <input
          type="search"
          aria-label="Filter fields"
          placeholder="Find a field..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="field-pick">
        {rows.map(({ i, path, value }) => (
          <label className="check-label" key={i}>
            <input
              type="checkbox"
              checked={selected.includes(i)}
              disabled={!selected.includes(i) && selected.length >= maxFields}
              onChange={(e) => change(toggle(selected, i, e.target.checked))}
            />
            <code>{path}</code>
            <strong>{value}</strong>
          </label>
        ))}
        {!rows.length && <p className="hint">No matching fields.</p>}
      </div>
      <p className="hint">
        One oracle per selected field. Array positions follow their index. Showing up to 100 numeric
        fields with up to six decimal places.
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
  useAsApi,
}: {
  url: string
  matched: Key[]
  fields: Key[]
  change: (fields: Key[]) => void
  open: (url: string) => void
  useAsApi: () => void
}) {
  return (
    <>
      <div className="small-title">Supported sources</div>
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
              {presetNames[k]}
            </button>
          ))}
      </div>
      {matched.length > 0 && (
        <>
          <div className="small-title">Data to extract</div>
          <div className="field-pick">
            {matched.map((k) => (
              <label className="check-label" key={k}>
                <input
                  type="checkbox"
                  checked={fields.includes(k)}
                  onChange={(e) => change(toggle(fields, k, e.target.checked))}
                />
                {sources[k].field} ({sources[k].unit})
              </label>
            ))}
          </div>
        </>
      )}
      {url.trim() && !matched.length && (
        <button type="button" className="flat switch-api" onClick={useAsApi}>
          Use this URL as a JSON API <ArrowRight />
        </button>
      )}
    </>
  )
}
