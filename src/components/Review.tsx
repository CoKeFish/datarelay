import { t, label, numberText } from '../i18n'
import { useEffect, useState } from 'react'
import { ArrowLeft, Check, ShieldCheck, Sparkles } from 'lucide-react'
import { makeFeed, meta, offline, serviceInfo, type Feed } from '../engine'
import { divided, scales } from '../recipe'
import { stamp } from '../format'
import {
  defaultChange,
  limitsFor,
  monthlyFees,
  updateFee,
  heartbeatSeconds,
  maxAgeSeconds,
  webDecimals,
  type Origin,
} from '../rule'
import { intervalName, periods, type Reading } from '../sources'
import { referenceUrl, tolerance } from '../alternatives'
import type { Wallet } from '../useWallet'
import { PasskeyForm } from './Account'
import { Evidence, Help, Val } from './ui'

export type Draft = {
  origin: Origin
  reading: Reading
  name: string
  alternative?: boolean
  /** The agent wrote its name, unit and scale. */
  byAgent?: boolean
}

/** The two divisors that need a word. The others are shown as plain numbers. */
const scaleNames: Record<number, string> = {
  1: '1 · as the page writes it',
  100: '100 · cents to units',
}
/** Shares of the first value. `null` accepts any change. */
const changes: [string, number | null][] = [
  ['25%', defaultChange],
  ['50%', 0.5],
  ['100%', 1],
  ['No limit', null],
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

/** The same draft with another unit. Only a number of the owner's choice can change it. */
const measuredIn = (draft: Draft, unit: string): Draft =>
  draft.origin.key === 'web'
    ? { ...draft, origin: { key: 'web', web: { ...draft.origin.web, unit } } }
    : draft
/** The page does not say what this number measures, so its owner is asked. */
const lacksUnit = ({ origin }: Draft) =>
  origin.key === 'web' && !origin.web.check && !origin.web.unit.trim()

function UnitField({
  title,
  unit,
  change,
  asked,
}: {
  title: string
  unit: string
  change: (unit: string) => void
  /** Shown in sight, with what happens when it stays empty. */
  asked?: boolean
}) {
  return (
    <label>
      <span className="label-line">
        {title}
        <Help
          text={t(
            'What the number measures: a currency (USD), % or °C. It is only a label and does not convert the value.',
          )}
        />
      </span>
      <input
        maxLength={10}
        placeholder="USD, %, °C"
        value={unit}
        onChange={(e) => change(e.target.value)}
      />
      {asked && !unit.trim() && (
        <small className="field-help">
          {t(
            'The page does not say it. Without a unit, a contract gets a number and nothing else.',
          )}
        </small>
      )}
    </label>
  )
}

function DraftRow({
  draft,
  edit,
  multiple,
  invalid,
  asked,
}: {
  multiple: boolean
  invalid: boolean
  /** Its unit was not found, so it is asked in sight and not among the details. */
  asked: boolean
  draft: Draft
  edit: (patch: Partial<Draft>) => void
}) {
  const { origin, reading, name } = draft
  const info = meta(origin)
  const nameField = (
    <label>
      {t('Oracle name')}
      <input
        maxLength={50}
        required
        value={name}
        onChange={(e) => edit({ name: e.target.value })}
      />
    </label>
  )
  // A scale the agent chose changes the value, so it opens in sight.
  const [scaled] = useState(Boolean(draft.byAgent && origin.web && origin.web.divide !== 1))
  const unitField = origin.key === 'web' && (
    <UnitField
      title={t('Unit of measure (optional)')}
      unit={origin.web.unit}
      change={(unit) => edit(measuredIn(draft, unit))}
      asked={asked}
    />
  )
  return (
    <div className={multiple ? 'review-row compact' : 'review-row'}>
      <div className="metric between">
        <div>
          <div className="small-title">
            {/* A cell has the heading of its column. Any other position is for machines. */}
            {multiple || draft.alternative || (origin.web && origin.web.locator.kind !== 'table')
              ? name
              : origin.web
                ? info.field
                : label(info.field)}
          </div>
          <Val k={origin.key} n={reading.value} unit={info.unit} />
        </div>
        <span className="passed">
          <ShieldCheck />
          {t('Checks passed')}
        </span>
      </div>
      {reading.comparison && origin.web?.check && (
        <p className="hint">
          <a href={referenceUrl(origin.web)} target="_blank" rel="noreferrer">
            MET Norway ↗
          </a>{' '}
          · {numberText(reading.comparison.value)} °C ·{' '}
          {t('Difference {delta} °C (limit {limit} °C)', {
            delta: numberText(Math.abs(reading.comparison.value - reading.value), 1),
            limit: tolerance,
          })}
        </p>
      )}
      <details className="flow-more" open={invalid || !multiple || undefined}>
        <summary>
          {multiple ? t('Details and name') : t('Source evidence')} ·{' '}
          {reading.sample ? t('Sample') : info.org}
        </summary>
        <Evidence k={origin.key} r={reading} web={origin.web} />
        {multiple && nameField}
      </details>
      <div>
        {!multiple && nameField}
        {asked && !multiple && unitField}
        {origin.key === 'web' && !origin.web.check && (
          <details className="flow-more" open={scaled || undefined}>
            <summary>
              {asked && !multiple ? t('Number adjustment') : t('Unit and number adjustment')}
            </summary>
            {(!asked || multiple) && unitField}
            <label>
              <span className="label-line">
                {t('Divide the number by')}
                <Help
                  text={t('For a page that gives a smaller unit than you want, such as cents.')}
                />
              </span>
              <select
                value={origin.web.divide}
                onChange={(e) => edit(rescale(draft, Number(e.target.value)) ?? {})}
              >
                {scales.map((scale) => (
                  <option key={scale} value={scale} disabled={!rescale(draft, scale)}>
                    {scaleNames[scale] ? label(scaleNames[scale]) : numberText(scale)}
                  </option>
                ))}
              </select>
              {origin.web.divide !== 1 && (
                <small className="field-help">
                  {t('Page: {page} → oracle: {value}', {
                    // What the page wrote, before dividing.
                    page: numberText(Number((reading.value * origin.web.divide).toFixed(6))),
                    value: numberText(reading.value),
                  })}
                </small>
              )}
            </label>
          </details>
        )}
      </div>
    </div>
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
  group,
  wallet: passkey,
  initial,
  minutes,
  back,
  add,
}: {
  initial: Draft[]
  minutes: number
  saved?: ReviewOptions
  /** The table or list that every value came from, if they share one. */
  group?: string
  wallet: Wallet
  back: (rows: Draft[], options: ReviewOptions) => void
  add: (feeds: Feed[]) => void
}) {
  const [drafts, setDrafts] = useState(initial)
  // Decided once, so the question stays in its place while it is answered.
  const [unmeasured] = useState(() => initial.map(lacksUnit))
  const [sharedUnit, setSharedUnit] = useState('')
  const missing = unmeasured.filter(Boolean).length
  const [frequency, setFrequency] = useState(saved?.frequency ?? minutes)
  const [change, setChange] = useState(saved?.change ?? 0)
  const [composite, setComposite] = useState(
    Boolean((saved ? saved.composite : group) && initial.length > 1),
  )
  const [groupName, setGroupName] = useState(saved?.groupName ?? group ?? '')
  // Signed in, the oracle is yours unless you choose to make it public.
  const wallet = passkey.who?.wallet
  const [mine, setMine] = useState(Boolean(wallet))
  // A server with a key pays the fees of passkey wallets, so people can have one.
  const [canOwn, setCanOwn] = useState(Boolean(wallet))
  // Whether the server creates the oracle for the visitor, and then owns it.
  const [byService, setByService] = useState(false)
  // Until the server answers, nobody was asked who owns the oracle, so it cannot be published.
  const [asked, setAsked] = useState(offline)
  const [fee, setFee] = useState(updateFee)
  const [updated, setUpdated] = useState<number>()
  useEffect(() => {
    if (offline) return
    const learn = (info: Awaited<ReturnType<typeof serviceInfo>>) => {
      setByService(Boolean(info.creates))
      if (info.wallets) setCanOwn(true)
      setFee(info.feePerReading ?? updateFee)
      setUpdated(info.feeUpdatedAt)
      setAsked(true)
    }
    // What is known already comes first, and the fee of this moment after it.
    void serviceInfo()
      .then(learn)
      .then(() => serviceInfo(true))
      .then(learn)
  }, [])
  const names = drafts.map((d) => d.name.trim())
  const distinct = names.every(Boolean) && new Set(names).size === names.length
  const error = !names.every(Boolean)
    ? t('Name each value.')
    : !distinct
      ? t('Use a different name for each value.')
      : composite && !groupName.trim()
        ? t('Enter a group name.')
        : ''
  /** Chose to own it and has no passkey yet. */
  const unsigned = mine && !wallet
  const valid = !error && !unsigned
  const share = changes[change][1]
  const hasFree = drafts.some((d) => d.origin.key === 'web')
  const fixed = drafts.filter(
    ({ origin, reading }) =>
      origin.key === 'web' && limitsFor(origin, reading.value, share).maxDelta === 0n,
  )

  function create() {
    const group = composite
      ? { id: crypto.randomUUID().slice(0, 8), name: groupName.trim() }
      : undefined
    add(
      drafts.map(({ origin, reading }, i) => {
        // Presets keep their reviewed limits.
        const maxChange = origin.key === 'web' ? changes[change][1] : undefined
        const ownedBy = mine ? wallet : undefined
        return makeFeed(origin, names[i], frequency, reading, { maxChange, group, ownedBy })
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
      {drafts.length > 1 && (
        <>
          <label className="check-label">
            <input
              type="checkbox"
              checked={composite}
              onChange={(e) => setComposite(e.target.checked)}
            />
            {t('Group these values under one ID')}
          </label>
          {composite && (
            <label>
              {t('Group name')}
              <input
                maxLength={32}
                required
                aria-describedby={!groupName.trim() ? 'review-note' : undefined}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
              />
            </label>
          )}
        </>
      )}
      {drafts.length > 1 && missing > 0 && (
        <UnitField
          title={
            missing === 1
              ? t('Unit of the value without one (optional)')
              : t('Unit of the {n} values without one (optional)', { n: missing })
          }
          unit={sharedUnit}
          change={(unit) => {
            setSharedUnit(unit)
            setDrafts((rows) => rows.map((row, n) => (unmeasured[n] ? measuredIn(row, unit) : row)))
          }}
          asked
        />
      )}
      {initial.some((draft) => draft.byAgent) && (
        <p className="hint by-agent">
          <Sparkles />
          {t('Name, unit and scale written by AI. Check them before you publish.')}
        </p>
      )}
      {drafts.map((draft, i) => (
        <DraftRow
          key={i}
          asked={unmeasured[i]}
          draft={draft}
          multiple={drafts.length > 1}
          invalid={!names[i] || names.indexOf(names[i]) !== i}
          edit={(patch) =>
            setDrafts((rows) => rows.map((row, n) => (n === i ? { ...row, ...patch } : row)))
          }
        />
      ))}
      <details className="flow-more" open={fixed.length > 0 || undefined}>
        <summary>
          {t('Check every')} {intervalName(frequency)}
          {hasFree ? ' · ' + t('Change limit') + ' ' + label(changes[change][0]) : ''}
        </summary>
        <div className={hasFree ? 'two-field' : ''}>
          <label>
            {t('Check every')}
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
              <span className="label-line">
                {t('Reject a change above')}
                <Help
                  end
                  text={t(
                    'A new reading that differs from the previous one by more than this share of the first value is not published. It guards against a broken page. Use No limit for prices that go on sale.',
                  )}
                />
              </span>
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
        {!offline && (
          <p className="hint">
            {t(
              'Publish changes and confirm every {time} if unchanged. If every check publishes, DataRelay pays about {xlm} XLM per month on Testnet.',
              {
                time: intervalName(heartbeatSeconds(maxAgeSeconds(frequency)) / 60),
                xlm: numberText(Number(monthlyFees(frequency, drafts.length, fee).toFixed(2))),
              },
            )}{' '}
            {updated
              ? t('Recent average: {fee} XLM per reading as of {time}.', {
                  fee: numberText(fee, 4),
                  time: stamp(updated),
                })
              : t('Fallback estimate: {fee} XLM per reading.', { fee: numberText(fee, 4) })}
          </p>
        )}
        {hasFree && share !== null && (
          <p className="hint">
            {drafts
              .filter(({ origin }) => origin.key === 'web')
              .map(({ origin, reading, name }, i) => (
                <span key={i} className="limit-line">
                  {name} · ±
                  {numberText(
                    Number(limitsFor(origin, reading.value, share).maxDelta) / 10 ** webDecimals,
                  )}
                </span>
              ))}
          </p>
        )}
      </details>
      {fixed.length > 0 && (
        <p className="notice" role="status">
          {t(
            'At six decimal places, the change limit for {names} rounds down to zero. Only unchanged values will pass. Choose a larger percentage or No limit to allow changes.',
            { names: fixed.map((draft) => draft.name).join(', ') },
          )}
        </p>
      )}
      {canOwn && !offline && (
        <fieldset className="owner-choice">
          <legend>{t('Who owns it?')}</legend>
          <label className="check-label">
            <input type="radio" name="owner" checked={!mine} onChange={() => setMine(false)} />
            <span className="field-description">
              <b>{t('Public')}</b>
              <small>
                {t('DataRelay owns it. No sign-in. Everyone who asks for this number shares it.')}
              </small>
            </span>
          </label>
          <label className="check-label">
            <input type="radio" name="owner" checked={mine} onChange={() => setMine(true)} />
            <span className="field-description">
              <b>{t('Mine, with a passkey')}</b>
              <small>
                {wallet
                  ? t('Your wallet {wallet} owns it.', {
                      wallet: wallet.slice(0, 6) + '…' + wallet.slice(-6),
                    })
                  : t('Your fingerprint, face or PIN opens a Stellar wallet that owns it.')}
              </small>
            </span>
          </label>
          {unsigned && <PasskeyForm wallet={passkey} />}
        </fieldset>
      )}
      <p className="hint" id="review-note" role="status">
        {error ||
          (offline
            ? t('Samples replay the same example and stay in this browser.')
            : unsigned
              ? t('Create your passkey, or use the one you have, to continue.')
              : mine
                ? t(
                    'Your passkey wallet will own it, and your device will ask for the passkey. DataRelay keeps it updated. The URL and values are public on Stellar Testnet.',
                  )
                : byService
                  ? t(
                      'It will be a public oracle on Stellar Testnet: DataRelay owns it and keeps it updated, anyone can read it, and it cannot be changed later.',
                    )
                  : t(
                      'The URL and values will be public on Stellar Testnet. Only test funds are used.',
                    ))}
      </p>
      <div className="actions">
        <button
          type="button"
          onClick={() => back(drafts, { frequency, change, composite, groupName })}
        >
          <ArrowLeft />
          {t('Back')}
        </button>
        <button className="primary" disabled={!valid || !asked}>
          <Check />
          {offline
            ? t('Approve & create')
            : composite || drafts.length === 1
              ? t('Create and publish')
              : t('Create and publish {n}', { n: drafts.length })}
        </button>
      </div>
    </form>
  )
}
