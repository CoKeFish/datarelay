import { t, label } from '../i18n'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, Globe2, Link2, Plus, RefreshCw, ScanSearch } from 'lucide-react'
import { fromServer, offline, read, serviceInfo, type Feed, type ServiceInfo } from '../engine'
import {
  exampleUrl,
  parseRowStep,
  publicUrl,
  type Candidate,
  type Inspection,
  type Locator,
  type Suggestion,
  type WebField,
} from '../recipe'
import type { Origin } from '../rule'
import { choices, sources, type Key } from '../sources'
import { FoundNumbers, PageSources, PresetFields } from './FieldPickers'
import { Review, type Draft, type ReviewOptions } from './Review'

type Edits = { name: string; unit?: string; divide?: number }
const fieldId = (url: string, locator: Locator) => JSON.stringify([url, locator])

type Found = Inspection & { url: string }
/** A number chosen on one address, kept while the owner adds others. */
type Kept = {
  url: string
  decimal: Found['decimal']
  via: Found['via']
  candidate: Candidate
  hint?: Suggestion
}
/** An agent can take a minute and a half to answer. */
const agentWait = 100_000
/** A composite oracle holds this many numbers at most. */
const maxFields = 8

/** A page waits its turn for the browser, and then the page itself can be slow. */
const browserWait = 100_000
async function inspect(input: string, inBrowser: boolean, canBrowse: boolean): Promise<Found> {
  // A fragment only scrolls the browser. The address is the same without it.
  const url = publicUrl(input.trim().split('#')[0])
  const ask = (deep: boolean) =>
    fromServer<Inspection>(
      `inspect?url=${encodeURIComponent(url)}${deep ? '&browser=1' : ''}`,
      deep ? browserWait : undefined,
    )
  let found = await ask(inBrowser)
  // A page that draws its numbers with scripts has none until a browser opens it.
  if (!found.candidates.length && !found.via && canBrowse) found = await ask(true)
  if (!found.candidates.length && !found.data?.length)
    throw Error(
      canBrowse
        ? t('No numbers found, even in a browser. The page may ask for a login.')
        : t('No numbers found. The page may draw its content with scripts or ask for a login.'),
    )
  return { ...found, url }
}
async function askAgent(url: string, request: string, inBrowser: boolean) {
  const query = new URLSearchParams({ url, request })
  if (inBrowser) query.set('browser', '1')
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
/** "XLM price" for a row found by its name, and the whole path otherwise. */
function jsonName(path: string[]) {
  const row = path.map(parseRowStep).filter(Boolean).at(-1)
  return row ? `${row.value} ${path.at(-1)}` : path.join('.')
}
function nameFor({ url, locator }: WebField) {
  const rate = exampleRate(url, locator)
  if (rate) return 'USD / ' + rate
  const label =
    locator.kind === 'json'
      ? jsonName(locator.path)
      : locator.kind === 'table'
        ? locator.row
        : locator.before
  return label.slice(-50) || new URL(url).hostname.slice(0, 50)
}
/** Write the recipe and read through it, as every later refresh will. */
async function draftWeb(
  { url, decimal, via, candidate, hint }: Kept,
  saved?: Edits,
): Promise<Draft> {
  const { locator } = candidate
  const unit = saved?.unit ?? (hint?.unit || candidate.unit)
  const web: WebField = { url, locator, decimal, divide: saved?.divide ?? hint?.divide ?? 1, unit }
  if (via) web.via = via
  const origin: Origin = { key: 'web', web }
  return {
    origin,
    reading: await read(origin, false),
    name: saved?.name ?? (hint?.name || nameFor(web)),
  }
}
async function draftPreset(key: Key, sample: boolean, saved?: Edits): Promise<Draft> {
  return {
    origin: { key },
    reading: await read({ key }, sample),
    name: saved?.name ?? label(sources[key].name),
  }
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
  const edits = useRef(new Map<string, Edits>())
  const [options, setOptions] = useState<ReviewOptions>()
  const addressCount = new Set(basket.map((item) => item.url)).size
  function back(rows: Draft[], preferences: ReviewOptions) {
    for (const { origin, name } of rows) {
      const web = origin.web
      edits.current.set(web ? fieldId(web.url, web.locator) : origin.key, {
        name,
        unit: web?.unit,
        divide: web?.divide,
      })
    }
    setOptions(preferences)
    setDrafts([])
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [server, setServer] = useState<ServiceInfo>({})
  useEffect(() => void serviceInfo().then(setServer), [])

  const chosen = (): Kept[] =>
    found
      ? selected.map((i) => ({
          url: found.url,
          decimal: found.decimal,
          via: found.via,
          candidate: found.candidates[i],
          hint: hints[i],
        }))
      : []
  /** Ready to preview the numbers kept from other addresses, with nothing new to read. */
  const onlyBasket = custom && !found && !url.trim() && basket.length > 0

  function open(text: string, any = custom) {
    if (custom !== any || (!custom && url !== text)) setOptions(undefined)
    setUrl(text)
    setFields(choices(text).slice(0, 1))
    setCustom(any)
    setError('')
    setFound(undefined)
    setSelected([])
    setHints({})
    if (any) setSampleMode(offline)
  }
  function addAnother() {
    setBasket([...basket, ...chosen()])
    open('', true)
  }
  async function ask(found: Found, request: string) {
    const suggestion = await askAgent(found.url, request, Boolean(found.via))
    if (!suggestion) return null
    setHints((known) => ({ ...known, [suggestion.index]: suggestion }))
    return suggestion.index
  }
  async function next() {
    if (!custom) {
      if (!fields.length)
        throw Error(t('Choose a preset and at least one field, or switch to Any address.'))
      setDrafts(
        await Promise.all(
          fields.map((key) => draftPreset(key, sampleMode, edits.current.get(key))),
        ),
      )
    } else if (found || onlyBasket) {
      const all = [...basket, ...chosen()]
      if (all.length > maxFields)
        throw Error(t('Choose up to {n} numbers in total.', { n: maxFields }))
      setDrafts(
        await Promise.all(
          all.map((item) =>
            draftWeb(item, edits.current.get(fieldId(item.url, item.candidate.locator))),
          ),
        ),
      )
    } else await look(url, false)
  }
  /** List the numbers of an address: as it is downloaded, or as a browser draws it. */
  async function look(address: string, inBrowser: boolean) {
    const result = await inspect(address, inBrowser, Boolean(server.browser))
    setFound(result)
    setSelected(suggested(result))
    setHints({})
  }
  async function attempt(work: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Could not read this source.'))
    } finally {
      setBusy(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void attempt(next)
  }
  /** Read the address that a page asked for its data, instead of the page. */
  function useData(address: string) {
    open(address, true)
    void attempt(() => look(address, false))
  }
  const steps = (
    <div className="steps">
      <span className="current">{t('01　Source')}</span>
      <b />
      <span className={drafts.length ? 'current' : ''}>{t('02　Review & create')}</span>
    </div>
  )
  if (drafts.length)
    return (
      <>
        {steps}
        <Review
          initial={drafts}
          minutes={custom ? 60 : sources[fields[0]].interval}
          saved={options}
          back={back}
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
              {t('Presets')}
            </button>
            <button
              type="button"
              aria-pressed={custom}
              onClick={() => open(!custom && matched.length ? '' : url, true)}
            >
              <ScanSearch />
              {t('Any address')}
            </button>
          </div>
          {custom && basket.length > 0 && (
            <div className="notice kept">
              <div className="between">
                <strong>
                  {t(
                    addressCount === 1
                      ? '{n} kept from {count} address'
                      : '{n} kept from {count} addresses',
                    { n: basket.length, count: addressCount },
                  )}
                </strong>
                <button type="button" className="flat" onClick={() => setBasket([])}>
                  {t('Clear')}
                </button>
              </div>
              <small>
                {basket.map((kept) => `${kept.hint?.name || kept.candidate.label}`).join(' · ')}
              </small>
            </div>
          )}
          <label>
            {custom ? t('Public page or JSON address') : t('Public URL')}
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
                {t('Try exchange rates')} <ArrowUpRight />
              </button>
              <small>HTML · JSON</small>
            </div>
          )}
          {custom && !found && !basket.length && (
            <p className="hint">
              {t(
                'Public HTTPS pages and JSON, without a login. DataRelay opens the address from its server and lists the numbers it finds. Never paste credentials. The address becomes public if you publish the oracle.',
              )}
            </p>
          )}
          {found && (
            <PageSources
              found={found}
              canBrowse={Boolean(server.browser)}
              browse={() => void attempt(() => look(found.url, true))}
              use={useData}
            />
          )}
          {found && found.candidates.length > 0 && (
            <>
              <FoundNumbers
                found={found}
                selected={selected}
                change={setSelected}
                ask={server.agent ? (request) => ask(found, request) : undefined}
              />
              <button
                type="button"
                className="flat add-address"
                disabled={!selected.length}
                onClick={addAnother}
              >
                <Plus />
                {t('Add numbers from another address')}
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
              {t('Use a built-in sample')}
              {offline ? t(' · Offline mode') : ''}
            </label>
          )}
          {unavailable && <p className="hint">{t('Offline mode only has the preset samples.')}</p>}
          {!custom && (
            <p className="hint">
              {t(
                'Choose one or more fields from a supported page. Each field becomes a separate oracle.',
              )}
            </p>
          )}
          {error && (
            <div className="notice error" role="alert">
              {label(error)}
            </div>
          )}
          <button
            className="primary wide"
            disabled={busy || unavailable || Boolean(found && !selected.length)}
          >
            {busy && <RefreshCw className="spin" />}
            {busy
              ? t('Reading source…')
              : custom && !found && !onlyBasket
                ? t('Find numbers')
                : t('Preview reading')}
            {!busy && <ArrowRight />}
          </button>
        </fieldset>
      </form>
    </>
  )
}
