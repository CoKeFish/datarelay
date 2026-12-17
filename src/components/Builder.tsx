import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, Globe2, Link2, RefreshCw, ScanSearch } from 'lucide-react'
import { fromServer, offline, read, type Feed } from '../engine'
import {
  exampleUrl,
  publicUrl,
  type Candidate,
  type Inspection,
  type Locator,
  type WebField,
} from '../recipe'
import type { Origin } from '../rule'
import { choices, sources, type Key } from '../sources'
import { FoundNumbers, PresetFields } from './FieldPickers'
import { Review, type Draft } from './Review'

type Found = Inspection & { url: string }
/** An agent can take a minute and a half to answer. */
const agentWait = 100_000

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
  return (await fromServer<{ index: number | null }>('suggest?' + query, agentWait)).index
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
/** Read the field again through its locator, as every later refresh will. */
async function draftWeb(url: string, { locator, unit }: Candidate): Promise<Draft> {
  const web = { url, locator, unit }
  const origin: Origin = { key: 'web', web }
  return { origin, reading: await read(origin, false), name: nameFor(web) }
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
  const [sampleMode, setSampleMode] = useState(offline)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [agent, setAgent] = useState(false)
  useEffect(() => {
    const known = (service: { agent?: boolean }) => setAgent(Boolean(service.agent))
    fromServer<{ agent?: boolean }>('service').then(known, () => {})
  }, [])

  function open(text: string, any = custom) {
    setUrl(text)
    setFields(choices(text).slice(0, 1))
    setCustom(any)
    setError('')
    setFound(undefined)
    setSelected([])
    setSampleMode(offline)
  }
  async function next() {
    if (!custom) {
      if (!fields.length)
        throw Error('Choose a preset and at least one field, or switch to Any address.')
      setDrafts(await Promise.all(fields.map((key) => draftPreset(key, sampleMode))))
    } else if (!found) {
      const result = await inspect(url)
      setFound(result)
      setSelected(suggested(result))
    } else {
      setDrafts(await Promise.all(selected.map((i) => draftWeb(found.url, found.candidates[i]))))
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
          {custom && !found && (
            <p className="hint">
              Public HTTPS pages and JSON, without a login. DataRelay opens the address from its
              server and lists the numbers it finds. Never paste credentials. The address becomes
              public if you publish the oracle.
            </p>
          )}
          {found && (
            <FoundNumbers
              found={found}
              selected={selected}
              change={setSelected}
              ask={agent ? (request) => askAgent(found.url, request) : undefined}
            />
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
            {busy ? 'Reading source…' : custom && !found ? 'Find numbers' : 'Preview reading'}
            {!busy && <ArrowRight />}
          </button>
        </fieldset>
      </form>
    </>
  )
}
