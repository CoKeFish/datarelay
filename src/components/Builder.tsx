import { useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, Braces, Globe2, Link2, RefreshCw } from 'lucide-react'
import {
  apiExample,
  discover,
  endpoint,
  extractField,
  snapshot,
  type ApiField,
  type Candidate,
  type Snapshot,
} from '../api'
import { offline, read, validate, type Feed } from '../engine'
import { choices, sources, type Key } from '../sources'
import { ApiFields, PresetFields } from './FieldPickers'
import { Review, type Draft } from './Review'

type Inspection = { response: Snapshot; candidates: Candidate[] }

async function inspect(url: string, sample: boolean): Promise<Inspection> {
  const clean = endpoint(url.trim())
  const response = await snapshot(clean, sample)
  const candidates = discover(clean, response.body)
  if (!candidates.length)
    throw Error(
      'No supported numbers found. Choose JSON with numeric fields up to six decimal places.',
    )
  return { response, candidates }
}
function suggested(candidates: Candidate[]) {
  if (candidates.length === 1) return [0]
  return candidates.flatMap(({ api }, i) =>
    api.url === apiExample && api.path[0] === 'rates' ? [i] : [],
  )
}
function nameFor({ url, path }: ApiField) {
  if (url === apiExample && path[0] === 'rates') return 'USD / ' + path.at(-1)
  return path.join('.').slice(-50) || new URL(url).hostname.slice(0, 50)
}
async function draftApi(api: ApiField, response: Snapshot): Promise<Draft> {
  const reading = await extractField(api, response)
  validate({ key: 'api', api }, reading.value)
  return { origin: { key: 'api', api }, reading, name: nameFor(api) }
}
async function draftPreset(key: Key, sample: boolean): Promise<Draft> {
  return { origin: { key }, reading: await read({ key }, sample), name: sources[key].name }
}

export function Builder({ initial, add }: { initial: string; add: (feeds: Feed[]) => void }) {
  const [url, setUrl] = useState(initial)
  const matched = choices(url)
  const [api, setApi] = useState(Boolean(initial.trim() && !matched.length))
  const [fields, setFields] = useState<Key[]>(matched.slice(0, 1))
  const [inspection, setInspection] = useState<Inspection>()
  const [selected, setSelected] = useState<number[]>([])
  const [sampleMode, setSampleMode] = useState(offline)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isExample = url === apiExample

  function open(text: string, custom = api) {
    setUrl(text)
    setFields(choices(text).slice(0, 1))
    setApi(custom)
    setError('')
    setInspection(undefined)
    setSelected([])
    setSampleMode(offline)
  }
  async function next() {
    if (!api) {
      if (!fields.length)
        throw Error('Choose a preset and at least one field, or switch to JSON API.')
      setDrafts(await Promise.all(fields.map((key) => draftPreset(key, sampleMode))))
    } else if (!inspection) {
      const found = await inspect(url, sampleMode)
      setInspection(found)
      setSelected(suggested(found.candidates))
    } else {
      const { candidates, response } = inspection
      setDrafts(await Promise.all(selected.map((i) => draftApi(candidates[i].api, response))))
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
      <span className="current">{'01\u3000Source'}</span>
      <b />
      <span className={drafts.length ? 'current' : ''}>{'02\u3000Review & create'}</span>
    </div>
  )
  if (drafts.length)
    return (
      <>
        {steps}
        <Review
          initial={drafts}
          minutes={api ? 60 : sources[fields[0]].interval}
          back={() => setDrafts([])}
          add={add}
        />
      </>
    )
  const unavailable = api && offline && !isExample
  return (
    <>
      {steps}
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="source-mode">
            <button type="button" aria-pressed={!api} onClick={() => open(api ? '' : url, false)}>
              <Globe2 />
              Presets
            </button>
            <button
              type="button"
              aria-pressed={api}
              onClick={() => open(!api && matched.length ? '' : url, true)}
            >
              <Braces />
              JSON API
            </button>
          </div>
          <label>
            {api ? 'Public GET endpoint' : 'Public URL'}
            <div className="input-wrap">
              <Link2 />
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder={api ? 'https://api.example.com/rates' : 'https://...'}
                value={url}
                onChange={(e) => open(e.target.value)}
              />
            </div>
          </label>
          {api && (
            <div className="api-caption between">
              <button type="button" className="flat" onClick={() => open(apiExample, true)}>
                Try exchange rates <ArrowUpRight />
              </button>
              <small>GET · JSON</small>
            </div>
          )}
          {api && !inspection && (
            <p className="hint">
              Public HTTPS only. The API must allow browser requests (CORS). Never paste
              credentials. Approved URLs are saved in this browser and become public if you publish
              the oracle.
            </p>
          )}
          {inspection && (
            <ApiFields
              candidates={inspection.candidates}
              selected={selected}
              change={setSelected}
            />
          )}
          {!api && (
            <PresetFields
              url={url}
              matched={matched}
              fields={fields}
              change={setFields}
              open={(source) => open(source, false)}
              useAsApi={() => open(url, true)}
            />
          )}
          {(!api || isExample) && !inspection && (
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
          {unavailable && (
            <p className="hint">Offline mode supports the exchange rates example only.</p>
          )}
          {!api && (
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
            disabled={busy || unavailable || Boolean(inspection && !selected.length)}
          >
            {busy && <RefreshCw className="spin" />}
            {busy ? 'Reading source…' : api && !inspection ? 'Inspect API' : 'Preview reading'}
            {!busy && <ArrowRight />}
          </button>
        </fieldset>
      </form>
    </>
  )
}
