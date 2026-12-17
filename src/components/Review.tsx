import { t, label } from '../i18n'
import { useState } from 'react'
import { ArrowLeft, Check, ShieldCheck } from 'lucide-react'
import { makeFeed, meta, type Feed } from '../engine'
import { divided, scales } from '../recipe'
import { defaultChange, type Origin } from '../rule'
import { periods, type Reading } from '../sources'
import { Evidence, Val } from './ui'

export type Draft = { origin: Origin; reading: Reading; name: string }

const scaleNames: Record<number, string> = {
  1: 'As written',
  10: '÷ 10',
  100: t('÷ 100 (cents)'),
  1000: '÷ 1,000',
  1000000: '÷ 1,000,000',
}
/** Shares of the first value. `null` accepts any change. */
const changes: [string, number | null][] = [
  ['25%', defaultChange],
  ['50%', 0.5],
  ['100%', 1],
  ['Any change', null],
]

/** Apply another scale to the number that was read. Nothing is fetched again. */
function rescale(draft: Draft, divide: number): Partial<Draft> | undefined {
  if (draft.origin.key !== 'web') return
  const { web } = draft.origin
  const written = Number((draft.reading.value * web.divide).toFixed(6))
  const value = divided(written, divide)
  if (value === undefined) return
  return {
    origin: { key: 'web', web: { ...web, divide } },
    reading: { ...draft.reading, value },
  }
}

function DraftRow({ draft, edit }: { draft: Draft; edit: (patch: Partial<Draft>) => void }) {
  const { origin, reading, name } = draft
  const info = meta(origin)
  return (
    <div className="review-row">
      <div className="metric between">
        <div>
          <div className="small-title">{origin.web ? info.field : label(info.field)}</div>
          <Val k={origin.key} n={reading.value} unit={info.unit} />
        </div>
        <span className="passed">
          <ShieldCheck />
          {t('Checks passed')}
        </span>
      </div>
      <Evidence k={origin.key} r={reading} web={origin.web} />
      <div className={origin.key === 'web' ? 'two-field' : ''}>
        <label>
          {t('Oracle name')}
          <input
            maxLength={50}
            required
            value={label(name)}
            onChange={(e) => edit({ name: e.target.value })}
          />
        </label>
        {origin.key === 'web' && (
          <>
            <label>
              {t('Unit (optional)')}
              <input
                maxLength={10}
                placeholder="USD, %, °C"
                value={origin.web.unit}
                onChange={(e) =>
                  edit({ origin: { key: 'web', web: { ...origin.web, unit: e.target.value } } })
                }
              />
            </label>
            <label>
              {t('Scale')}
              <select
                value={origin.web.divide}
                onChange={(e) => edit(rescale(draft, Number(e.target.value)) ?? {})}
              >
                {scales.map((scale) => (
                  <option key={scale} value={scale} disabled={!rescale(draft, scale)}>
                    {label(scaleNames[scale])}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
    </div>
  )
}
function hint(valid: boolean, sample: boolean) {
  if (!valid) return t('Give each oracle a distinct name, and the composite a name too.')
  if (sample) return t('Samples replay the same example and stay in this browser.')
  return t(
    'Scheduled checks run while this dashboard is open. Publish to Testnet from the next screen.',
  )
}

export type ReviewOptions = {
  frequency: number
  change: number
  composite: boolean
  groupName: string
}

export function Review({
  saved,
  initial,
  minutes,
  back,
  add,
}: {
  initial: Draft[]
  minutes: number
  saved?: ReviewOptions
  back: (rows: Draft[], options: ReviewOptions) => void
  add: (feeds: Feed[]) => void
}) {
  const [drafts, setDrafts] = useState(initial)
  const [frequency, setFrequency] = useState(saved?.frequency ?? minutes)
  const [change, setChange] = useState(saved?.change ?? 0)
  const [composite, setComposite] = useState(Boolean(saved?.composite && initial.length > 1))
  const [groupName, setGroupName] = useState(saved?.groupName ?? '')
  const names = drafts.map((d) => d.name.trim())
  const distinct = names.every(Boolean) && new Set(names).size === names.length
  const valid = distinct && (!composite || Boolean(groupName.trim()))
  const hasFree = drafts.some((d) => d.origin.key === 'web')

  function create() {
    const group = composite
      ? { id: crypto.randomUUID().slice(0, 8), name: groupName.trim() }
      : undefined
    add(
      drafts.map(({ origin, reading }, i) => {
        // Presets keep their reviewed limits.
        const maxChange = origin.key === 'web' ? changes[change][1] : undefined
        return makeFeed(origin, names[i], frequency, reading, { maxChange, group })
      }),
    )
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) create()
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
      <div className={hasFree ? 'two-field' : ''}>
        <label>
          {t('Refresh every')}
          <select value={frequency} onChange={(e) => setFrequency(Number(e.target.value))}>
            {Object.entries(periods).map(([value, name]) => (
              <option key={value} value={value}>
                {name === 'hour' ? t('1 hour') : name === 'day' ? t('24 hours') : label(name)}
              </option>
            ))}
          </select>
        </label>
        {hasFree && (
          <label>
            {t('Largest change accepted')}
            <select value={change} onChange={(e) => setChange(Number(e.target.value))}>
              {changes.map(([name], i) => (
                <option key={name} value={i}>
                  {label(name)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {drafts.length > 1 && (
        <>
          <label className="check-label">
            <input
              type="checkbox"
              checked={composite}
              onChange={(e) => setComposite(e.target.checked)}
            />
            {t('Keep them in one composite oracle')}
          </label>
          {composite && (
            <label>
              {t('Composite name')}
              <input
                maxLength={32}
                required
                placeholder={t('Game prices')}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
            </label>
          )}
        </>
      )}
      <p className="hint">{hint(valid, drafts[0].reading.sample)}</p>
      <div className="actions">
        <button
          type="button"
          onClick={() => back(drafts, { frequency, change, composite, groupName })}
        >
          <ArrowLeft />
          {t('Back')}
        </button>
        <button className="primary" disabled={!valid}>
          <Check />
          {composite
            ? t('Create composite oracle')
            : drafts.length === 1
              ? t('Approve & create')
              : t('Create {n} oracles', { n: drafts.length })}
        </button>
      </div>
    </form>
  )
}
