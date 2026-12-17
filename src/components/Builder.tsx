import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, Globe2, Link2, Plus, RefreshCw, ScanSearch } from 'lucide-react'
import { fromServer, offline, read, type Feed } from '../engine'
import {
  exampleUrl,
  publicUrl,
  type Candidate,
  type Inspection,
  type Locator,
  type Suggestion,
  type WebField,
} from '../recipe'
import type { Origin } from '../rule'
import { choices, sources, type Key } from '../sources'
import { FoundNumbers, PresetFields } from './FieldPickers'
import { Review, type Draft } from './Review'

type Found = Inspection & { url: string }
/** A number chosen on one address, kept while the owner adds others. */
type Kept = { url: string; decimal: Found['decimal']; candidate: Candidate; hint?: Suggestion }
/** An agent can take a minute and a half to answer. */
const agentWait = 100_000
/** A composite oracle holds this many numbers at most. */
const maxFields = 8

async function inspect(input: string): Promise<Found> {
  // A fragment only scrolls the browser. The address is the same without it.
  const url = publicUrl(input.trim().split('#')[0])
  const found = await fromServer<Inspection>('inspect?url=' + encodeURIComponent(url))
  if (!found.candidates.length)
    throw Error('No numbers found. The page may draw its content with scripts or ask for a login.')
  return { ...found, url }
}
async function askAgent(url: string, request: string) {
  const query = new URLSearchParams({ url, request })
  const answer = await fromServer<{ suggestion: Suggestion | null }>('suggest?' + query, agentWait)
  return answer.suggestion
}
const exampleRate = (url: string, locator: Locator) =>
  url === exampleUrl && locator.kind === 'json' && locator.path[0] === 'rates'
    ? locator.path.at(-1)
    : undefined
function suggested({ url, candidates }: Found) {
  if (candidates.length === 1) return [0]
  return candidates.flatMap(({ locator }, i) => (exampleRate(url, locator) ? [i] : []))
}
function nameFor({ url, locator }: WebField) {
  const rate = exampleRate(url, locator)
  if (rate) return 'USD / ' + rate
  const label =
    locator.kind === 'json'
      ? locator.path.join('.')
      : locator.kind === 'table'
        ? locator.row
        : locator.before
  return label.slice(-50) || new URL(url).hostname.slice(0, 50)
}
/** Write the recipe and read through it, as every later refresh will. */
async function draftWeb({ url, decimal, candidate, hint }: Kept): Promise<Draft> {
  const { locator } = candidate
  const unit = hint?.unit || candidate.unit
  const web: WebField = { url, locator, decimal, divide: hint?.divide ?? 1, unit }
  const origin: Origin = { key: 'web', web }
  return { origin, reading: await read(origin, false), name: hint?.name || nameFor(web) }
}
async function draftPreset(key: Key, sample: boolean): Promise<Draft> {
  return { origin: { key }, reading: await read({ key }, sample), name: sources[key].name }
}

export function Builder({ initial, add }: { initial: string; add: (feeds: Feed[]) => void }) {
  const [url, setUrl] = useState(initial)
  const matched = choices(url)
  const [custom, setCustom] = useState(Boolean(initial.trim() && !matched.length))
  const [fields, setFields] = useState<Key[]>(matched.slice(0, 1))
  const [found, setFound] = useState<Found>()
  const [selected, setSelected] = useState<number[]>([])
  const [hints, setHints] = useState<Record<number, Suggestion>>({})
  const [basket, setBasket] = useState<Kept[]>([])
  const [sampleMode, setSampleMode] = useState(offline)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [agent, setAgent] = useState(false)
  useEffect(() => {
    const known = (service: { agent?: boolean }) => setAgent(Boolean(service.agent))
    fromServer<{ agent?: boolean }>('service').then(known, () => {})
  }, [])

  const chosen = (): Kept[] =>
    found
      ? selected.map((i) => ({
          url: found.url,
          decimal: found.decimal,
          candidate: found.candidates[i],
          hint: hints[i],
        }))
      : []
  /** Ready to preview the numbers kept from other addresses, with nothing new to read. */
  const onlyBasket = custom && !found && !url.trim() && basket.length > 0

  function open(text: string, any = custom) {
    setUrl(text)
    setFields(choices(text).slice(0, 1))
    setCustom(any)
    setError('')
    setFound(undefined)
    setSelected([])
    setHints({})
    setSampleMode(offline)
  }
  function addAnother() {
    setBasket([...basket, ...chosen()])
    open('', true)
  }
  async function ask(found: Found, request: string) {
    const suggestion = await askAgent(found.url, request)
    if (!suggestion) return null
    setHints((known) => ({ ...known, [suggestion.index]: suggestion }))
    return suggestion.index
  }
  async function next() {
    if (!custom) {
      if (!fields.length)
        throw Error('Choose a preset and at least one field, or switch to Any address.')
      setDrafts(await Promise.all(fields.map((key) => draftPreset(key, sampleMode))))
    } else if (found || onlyBasket) {
      const all = [...basket, ...chosen()]
      if (all.length > maxFields) throw Error(`Choose up to ${maxFields} numbers in total.`)
      setDrafts(await Promise.all(all.map(draftWeb)))
    } else {
      const result = await inspect(url)
      setFound(result)
      setSelected(suggested(result))
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await next()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read this source.')
    } finally {
      setBusy(false)
    }
  }
  const steps = (
    <div className="steps">
      <span className="current">{'01　Source'}</span>
      <b />
      <span className={drafts.length ? 'current' : ''}>{'02　Review & create'}</span>
    </div>
  )
  if (drafts.length)
    return (
      <>
        {steps}
        <Review
          initial={drafts}
          minutes={custom ? 60 : sources[fields[0]].interval}
          back={() => setDrafts([])}
          add={add}
        />
      </>
    )
  const unavailable = custom && offline
  return (
    <>
      {steps}
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="source-mode">
            <button
              type="button"
              aria-pressed={!custom}
              onClick={() => open(custom ? '' : url, false)}
            >
              <Globe2 />
              Presets
            </button>
            <button
              type="button"
              aria-pressed={custom}
              onClick={() => open(!custom && matched.length ? '' : url, true)}
            >
              <ScanSearch />
              Any address
            </button>
          </div>
          {custom && basket.length > 0 && (
            <div className="notice kept">
              <div className="between">
                <strong>
                  {basket.length} kept from {new Set(basket.map((kept) => kept.url)).size} address
                  {new Set(basket.map((kept) => kept.url)).size > 1 ? 'es' : ''}
                </strong>
                <button type="button" className="flat" onClick={() => setBasket([])}>
                  Clear
                </button>
              </div>
              <small>
                {basket.map((kept) => `${kept.hint?.name || kept.candidate.label}`).join(' · ')}
              </small>
            </div>
          )}
          <label>
            {custom ? 'Public page or JSON address' : 'Public URL'}
            <div className="input-wrap">
              <Link2 />
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder={custom ? 'https://example.com/prices' : 'https://...'}
                value={url}
                onChange={(e) => open(e.target.value)}
              />
            </div>
          </label>
          {custom && (
            <div className="api-caption between">
              <button type="button" className="flat" onClick={() => open(exampleUrl, true)}>
                Try exchange rates <ArrowUpRight />
              </button>
              <small>HTML · JSON</small>
            </div>
          )}
          {custom && !found && !basket.length && (
            <p className="hint">
              Public HTTPS pages and JSON, without a login. DataRelay opens the address from its
              server and lists the numbers it finds. Never paste credentials. The address becomes
              public if you publish the oracle.
            </p>
          )}
          {found && (
            <>
              <FoundNumbers
                found={found}
                selected={selected}
                change={setSelected}
                ask={agent ? (request) => ask(found, request) : undefined}
              />
              <button
                type="button"
                className="flat add-address"
                disabled={!selected.length}
                onClick={addAnother}
              >
                <Plus />
                Add numbers from another address
              </button>
            </>
          )}
          {!custom && (
            <PresetFields
              url={url}
              matched={matched}
              fields={fields}
              change={setFields}
              open={(source) => open(source, false)}
              readAnyway={() => open(url, true)}
            />
          )}
          {!custom && (
            <label className="check-label">
              <input
                type="checkbox"
                disabled={offline}
                checked={sampleMode}
                onChange={(e) => {
                  setError('')
                  setSampleMode(e.target.checked)
                }}
              />
              Use a built-in sample{offline ? ' · Offline mode' : ''}
            </label>
          )}
          {unavailable && <p className="hint">Offline mode only has the preset samples.</p>}
          {!custom && (
            <p className="hint">
              Choose one or more fields from a supported page. Each field becomes a separate oracle.
            </p>
          )}
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          <button
            className="primary wide"
            disabled={busy || unavailable || Boolean(found && !selected.length)}
          >
            {busy && <RefreshCw className="spin" />}
            {busy
              ? 'Reading source…'
              : custom && !found && !onlyBasket
                ? 'Find numbers'
                : 'Preview reading'}
            {!busy && <ArrowRight />}
          </button>
        </fieldset>
      </form>
    </>
  )
}
