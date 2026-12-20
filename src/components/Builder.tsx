import { t, label, getLanguage } from '../i18n'
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Link2, Plus, RefreshCw } from 'lucide-react'
import {
  callServer,
  fromServer,
  offline,
  read,
  serviceInfo,
  type Feed,
  type ServiceInfo,
} from '../engine'
import {
  encodeSource,
  exampleUrl,
  locatorKey,
  parseRowStep,
  publicUrl,
  type Candidate,
  type Guidance,
  type Inspection,
  type Locator,
  type Suggestion,
  type WebField,
} from '../recipe'
import { guidanceFor, most } from '../suggestions'
import { titleOf } from '../directory'
import type { Origin } from '../rule'
import { choices, sources, type Key } from '../sources'
import {
  FoundNumbers,
  PageSources,
  PresetFields,
  PresetChoices,
  type Relevance,
} from './FieldPickers'
import { Review, type Draft, type ReviewOptions } from './Review'
import { alternativeFor, locationHint, providerAddress } from '../alternatives'
import { popularFor } from '../popular'
import { SourceAlternative, type Recovery } from './SourceAlternative'
import type { Wallet } from '../useWallet'
import { Problem } from './ui'

type Edits = { name: string; unit?: string; divide?: number }
const fieldId = (url: string, locator: Locator) => JSON.stringify([url, locator])

type Found = Inspection & { url: string }
/** A number chosen on one address, kept while the owner adds others. */
type Kept = {
  url: string
  decimal: Found['decimal']
  via: Found['via']
  candidate: Candidate
  name?: string
  hint?: Suggestion
}
/** An agent can take a minute and a half to answer. */
const agentWait = 100_000
/** A composite oracle holds this many numbers at most. */
const maxFields = most

const redirectLoop = 'The address redirects too many times.'
/** A page, not an API, where no number has a unit or a name that says what it is. */
const nothingStandsOut = (found: Inspection, guidance: Guidance) =>
  !guidance.suggestions.length &&
  !guidance.lists.length &&
  found.candidates.every((c) => c.locator.kind !== 'json')
/** A page waits its turn for the browser, and then the page itself can be slow. */
const browserWait = 100_000
async function inspect(
  input: string,
  inBrowser: boolean,
  canBrowse: boolean,
  request: string,
): Promise<Found> {
  // A fragment only scrolls the browser. The address is the same without it.
  const url = publicUrl(input.trim().split('#')[0])
  const query = new URLSearchParams({ url, lang: getLanguage() })
  if (request.trim()) query.set('request', request.trim())
  const ask = (deep: boolean) =>
    fromServer<Inspection>(
      'inspect?' + query + (deep ? '&browser=1' : ''),
      deep ? browserWait : undefined,
    )
  const described = (one: Inspection) =>
    one.guidance?.lists ? one.guidance : guidanceFor(one, getLanguage(), request)
  let found: Inspection
  try {
    found = await ask(inBrowser)
  } catch (error) {
    // A browser keeps the cookies that such a chain of redirects is waiting for.
    const looping = error instanceof Error && error.message === redirectLoop
    if (!looping || inBrowser || !canBrowse) throw error
    found = await ask(true)
  }
  if (!found.via && canBrowse) {
    // A page that draws its numbers with scripts has none until a browser opens it.
    if (!found.candidates.length) found = await ask(true)
    else if (nothingStandsOut(found, described(found))) {
      // Or it has only strays, like the year in its footer. A browser sees those and
      // whatever the scripts add. What was read stays if the browser fails or sees less.
      const opened = await ask(true).catch(() => undefined)
      if (opened && opened.candidates.length >= found.candidates.length) found = opened
    }
  }
  if (!found.candidates.length && !found.data?.length)
    throw Error(
      canBrowse
        ? t(
            'No numbers found, even in a browser. The site may refuse automated readers or ask for a login.',
          )
        : t(
            'No numbers found. The page may draw its content with scripts, refuse automated readers or ask for a login.',
          ),
    )
  // A server of an earlier version sends no lists. The page then works them out itself.
  return { ...found, url, guidance: described(found) }
}
const agentQuery = ({ url, via }: Found, more: Record<string, string> = {}) =>
  new URLSearchParams({ url, lang: getLanguage(), ...(via ? { browser: '1' } : {}), ...more })
/** Place what the agent said on the number it spoke of, if the page still has it there. */
function hintAt(found: Found, locator: Locator, said: Omit<Suggestion, 'index'>) {
  const key = locatorKey(locator)
  const index = found.candidates.findIndex((c) => locatorKey(c.locator) === key)
  if (index < 0) return null
  const { divide, unit, name } = said
  const candidate = found.candidates[index]
  if (candidate.locator.kind !== 'offer') return { index, divide, unit, name }
  // A store page already says what each offer is.
  return {
    index,
    divide: 1,
    unit: candidate.unit,
    name: displayFieldName(found, index) ?? candidate.label,
  }
}
/** The rules choose what to show when the agent takes longer than this. */
const relevanceWait = 8_000
/** What the agent finds relevant on a page. The rules choose when it does not answer. */
async function askRelevance(found: Found): Promise<Relevance | undefined> {
  type Said = {
    numbers: (Omit<Suggestion, 'index'> & { locator: Locator })[]
    lists: { name: string; column: string }[]
  }
  const said = await fromServer<Said>('relevant?' + agentQuery(found), relevanceWait).catch(
    () => undefined,
  )
  if (!said) return
  const known = found.guidance?.lists ?? []
  const numbers = said.numbers.flatMap(({ locator, ...one }) => hintAt(found, locator, one) ?? [])
  const lists = said.lists
    .map(({ name, column }) => known.findIndex((l) => l.name === name && l.column === column))
    .filter((i, n, all) => i >= 0 && all.indexOf(i) === n)
  return numbers.length || lists.length ? { numbers, lists } : undefined
}
async function askAgent(found: Found, request: string) {
  const answer = await fromServer<{ suggestion: Suggestion | null; locator?: Locator }>(
    'suggest?' + agentQuery(found, { request }),
    agentWait,
  )
  return answer.suggestion && answer.locator
    ? hintAt(found, answer.locator, answer.suggestion)
    : null
}
/** A name, a unit and a scale cost the agent a few seconds. After this, the rules' own serve. */
const describeWait = 45_000
/**
 * The agent writes the recipe of every number that was chosen: what it is called, what it
 * is measured in and whether it must be divided. It never supplies the value.
 */
async function describeAll(items: Kept[], isEdited: (item: Kept) => boolean): Promise<Kept[]> {
  const asked = items.filter(
    (item) => !item.hint && !isEdited(item) && item.candidate.locator.kind !== 'offer',
  )
  if (!asked.length || !(await serviceInfo()).agent) return items
  const sources = asked.map(({ url, decimal, via, candidate: { locator } }) =>
    encodeSource({ url, decimal, divide: 1, locator, ...(via ? { via } : {}) }),
  )
  const answers = await callServer('describe', describeWait, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sources, language: getLanguage() }),
  })
    .then((response) => (response.ok ? response.json() : undefined))
    .then((body) => (body?.descriptions ?? []) as (Omit<Suggestion, 'index'> | null)[])
    .catch(() => [])
  const names = answers.map((answer) => answer?.name)
  return items.map((item) => {
    const n = asked.indexOf(item)
    const answer = answers[n]
    if (!answer) return item
    // Two numbers with one name cannot be told apart. The rules name each by its place.
    const name = names.indexOf(answer.name) === names.lastIndexOf(answer.name) ? answer.name : ''
    return { ...item, hint: { ...answer, name, index: 0 } }
  })
}
const exampleRate = (url: string, locator: Locator) =>
  url === exampleUrl && locator.kind === 'json' && locator.path[0] === 'rates'
    ? locator.path.at(-1)
    : undefined
function displayFieldName(found: Found, i: number) {
  const field = found.guidance?.fields[i]
  if (!field) return
  const { locator } = found.candidates[i]
  if (locator.kind === 'offer') return (field.name + ' · ' + field.detail).slice(0, 50)
  if (locator.kind === 'json' && locator.path[0] === 'rates' && found.baseCurrency)
    return found.baseCurrency + ' / ' + locator.path.at(-1)
}
function suggested({ url, candidates }: Found) {
  if (candidates.length === 1) return [0]
  return candidates.flatMap(({ locator }, i) => (exampleRate(url, locator) ? [i] : []))
}
/** "XLM price" for a row found by its name. Otherwise what its record or its path says. */
function jsonName(locator: Locator & { kind: 'json' }, url: string, said?: string) {
  const { path } = locator
  const row = path.map(parseRowStep).filter(Boolean).at(-1)
  return row ? `${row.value} ${path.at(-1)}` : titleOf(locator, url, said)
}
function nameFor({ url, locator }: WebField, said?: string) {
  const rate = exampleRate(url, locator)
  if (rate) return 'USD / ' + rate
  if (locator.kind === 'offer') return locator.metric + ' #' + locator.packageId
  const label =
    locator.kind === 'json'
      ? jsonName(locator, url, said)
      : locator.kind === 'table'
        ? locator.row
        : (said ?? locator.before)
  return label.slice(-50) || new URL(url).hostname.slice(0, 50)
}
/** Write the recipe and read through it, as every later refresh will. */
async function draftWeb(
  { url, decimal, via, candidate, hint, name }: Kept,
  saved?: Edits,
): Promise<Draft> {
  const { locator } = candidate
  const unit = saved?.unit ?? (hint?.unit || candidate.unit)
  const web: WebField = { url, locator, decimal, divide: saved?.divide ?? hint?.divide ?? 1, unit }
  if (locator.kind === 'table') web.tableLabel = candidate.label
  if (via) web.via = via
  const origin: Origin = { key: 'web', web }
  return {
    origin,
    reading: await read(origin, false),
    name:
      saved?.name ??
      (hint?.name || name || web.tableLabel?.slice(0, 50) || nameFor(web, candidate.name)),
    byAgent: Boolean(hint && !saved),
  }
}
async function draftPreset(key: Key, sample: boolean, saved?: Edits): Promise<Draft> {
  return {
    origin: { key },
    reading: await read({ key }, sample),
    name: saved?.name ?? label(sources[key].name),
  }
}

type Props = {
  initial: string
  add: (feeds: Feed[]) => void
  /** The passkey wallet of this browser, signed in or not. It can own what is created. */
  wallet: Wallet
}
export function Builder({ initial, add, wallet }: Props) {
  const [url, setUrl] = useState(initial)
  const matched = choices(url)
  const [forceWeb, setForceWeb] = useState(false)
  const [fields, setFields] = useState<Key[]>(matched.slice(0, 1))
  const [request, setRequest] = useState('')
  const [found, setFound] = useState<Found>()
  const [selected, setSelected] = useState<number[]>([])
  const [hints, setHints] = useState<Record<number, Suggestion>>({})
  const [relevance, setRelevance] = useState<Relevance>()
  const [choosing, setChoosing] = useState(false)
  const [basket, setBasket] = useState<Kept[]>([])
  const custom = forceWeb || basket.length > 0 || !matched.length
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
  const [busy, setBusy] = useState(Boolean(initial.trim() && custom && !offline))
  const [recovery, setRecovery] = useState<Recovery>()
  const [error, setError] = useState('')
  const [server, setServer] = useState<ServiceInfo>({})

  const chosen = (): Kept[] =>
    found
      ? selected.map((i) => ({
          url: found.url,
          decimal: found.decimal,
          via: found.via,
          candidate: found.candidates[i],
          name: displayFieldName(found, i),
          hint: hints[i] ?? relevance?.numbers.find(({ index }) => index === i),
        }))
      : []
  /** Ready to preview the numbers kept from other addresses, with nothing new to read. */
  const onlyBasket = custom && !found && !url.trim() && basket.length > 0

  function open(text: string, asWeb = false) {
    if (!basket.length) setOptions(undefined)
    setRecovery(undefined)
    setUrl(text)
    if (!text.trim() || (found && !asWeb)) setRequest('')
    setFields(choices(text).slice(0, 1))
    setForceWeb(asWeb)
    setError('')
    setFound(undefined)
    setSelected([])
    setHints({})
  }
  function addAnother() {
    setBasket([...basket, ...chosen()])
    open('', true)
  }
  async function next() {
    if (!custom) {
      if (!fields.length) throw Error(t('Choose your data'))
      setDrafts(
        await Promise.all(fields.map((key) => draftPreset(key, offline, edits.current.get(key)))),
      )
    } else if (found || onlyBasket) {
      const all = [...basket, ...chosen()]
      if (all.length > maxFields)
        throw Error(t('Choose up to {n} numbers in total.', { n: maxFields }))
      const savedFor = (item: Kept) => edits.current.get(fieldId(item.url, item.candidate.locator))
      const written = await describeAll(all, (item) => Boolean(savedFor(item)))
      setDrafts(await Promise.all(written.map((item) => draftWeb(item, savedFor(item)))))
    } else await look(url, false)
  }
  /** List the numbers of an address: as it is downloaded, or as a browser draws it. */
  async function look(address: string, inBrowser: boolean, original = false) {
    const source = new URL(publicUrl(providerAddress(address)))
    function recover(failed = false) {
      const kind = alternativeFor(source, request, failed)
      if (!kind) return false
      setFound(undefined)
      setSelected([])
      setRecovery({
        kind,
        host: source.hostname,
        city: kind === 'weather' ? locationHint(source, request) : '',
        league: /champions-league/i.test(source.pathname)
          ? 'ucl'
          : /2-bundesliga/i.test(source.pathname)
            ? 'bl2'
            : 'bl1',
      })
      return true
    }
    // Offer the known public provider before sending a request to a restricted page.
    const catalog = !original && popularFor(source)
    if (catalog) {
      setFound(undefined)
      setSelected([])
      setRecovery({ kind: 'catalog', host: source.hostname, catalog })
      return
    }
    if (!original && recover()) return
    let result: Found
    try {
      result = await inspect(
        source.href,
        inBrowser,
        Boolean((await serviceInfo()).browser),
        request,
      )
    } catch (error) {
      if (!original && recover(true)) return
      throw error
    }
    setRecovery(undefined)
    const agent = Boolean((await serviceInfo()).agent)
    // It comes before the list is shown, so nothing moves under the finger of the visitor.
    setChoosing(agent && !request.trim())
    const relevant =
      agent && !request.trim() && result.candidates.length ? await askRelevance(result) : undefined
    setChoosing(false)
    setRelevance(relevant)
    setFound(result)
    setSelected(request.trim() ? [] : suggested(result).slice(0, maxFields - basket.length))
    setHints({})
    // Whoever says what they want gets it chosen. If the agent finds nothing, the matches stay.
    if (!request.trim() || !agent) return
    const hint = await askAgent(result, request).catch(() => null)
    if (!hint) return
    setSelected([hint.index])
    setHints({ [hint.index]: hint })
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
  function useAlternative(web: WebField, name: string) {
    void attempt(async () => {
      if (basket.length >= maxFields)
        throw Error(t('Choose up to {n} numbers in total.', { n: maxFields }))
      const saved = edits.current.get(fieldId(web.url, web.locator))
      const origin: Origin = {
        key: 'web',
        web: web.check
          ? web
          : { ...web, divide: saved?.divide ?? web.divide, unit: saved?.unit ?? web.unit },
      }
      const [reading, ...other] = await Promise.all([
        read(origin, false),
        ...basket.map((item) =>
          draftWeb(item, edits.current.get(fieldId(item.url, item.candidate.locator))),
        ),
      ] as const)
      setDrafts([...other, { origin, reading, name: saved?.name ?? name, alternative: true }])
    })
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!recovery) void attempt(next)
  }
  /** Read the address that a page asked for its data, instead of the page. */
  function useData(address: string) {
    open(address, true)
    void attempt(() => look(address, false))
  }
  // The desk already collected the address. Inspect it without asking for another submit.
  const start = useEffectEvent(async () => {
    if (initial.trim() && custom && !offline) await attempt(() => look(initial, false))
  })
  useEffect(() => {
    void serviceInfo().then((info) => {
      setServer(info)
      void start()
    })
  }, [])
  /** Rows picked from one table or list belong together, under its name. */
  function sharedList() {
    if (basket.length || !found || selected.length < 2) return
    const group = found.guidance?.lists.find((one) => selected.every((i) => one.rows.includes(i)))
    return group && [group.name, group.column].filter(Boolean).join(' ').slice(0, 32).trim()
  }
  const reviewing = drafts.length > 0
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const title = heading.current
    title?.closest('dialog')?.scrollTo(0, 0)
    title?.focus({ preventScroll: true })
  }, [reviewing])
  const picking = !custom || Boolean(found || recovery)
  const steps = (
    <h3 className="flow-title" tabIndex={-1} ref={heading}>
      {reviewing ? t('Verify the data') : picking ? t('Choose your data') : t('Paste a URL')}
    </h3>
  )
  const review = reviewing && (
    <Review
      initial={drafts}
      minutes={custom ? 60 : sources[fields[0]].interval}
      saved={options}
      group={sharedList()}
      wallet={wallet}
      back={back}
      add={add}
    />
  )
  if (reviewing && !recovery)
    return (
      <>
        {steps}
        {review}
      </>
    )
  const unavailable = custom && offline
  return (
    <>
      {steps}
      {review}
      <form hidden={reviewing} onSubmit={submit}>
        <fieldset disabled={busy || reviewing}>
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
                <button
                  type="button"
                  className="flat"
                  onClick={() => {
                    setBasket([])
                    open(url)
                  }}
                >
                  {t('Clear')}
                </button>
              </div>
              <small>
                {basket.map((kept) => `${kept.hint?.name || kept.candidate.label}`).join(' · ')}
              </small>
            </div>
          )}
          <label>
            <div className="input-wrap">
              <Link2 />
              <input
                aria-label={t('Public URL')}
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com/prices"
                value={url}
                onChange={(e) => open(e.target.value)}
              />
            </div>
          </label>
          {!recovery && !found && custom && !onlyBasket && !offline && (
            <p className="hint">
              {t('Public HTTPS page or API. Never paste passwords or API keys.')}
            </p>
          )}
          {!recovery && url.trim() && custom && !offline && !found && (
            <label>
              {t('What do you want to track? (optional)')}
              <input
                type="search"
                value={request}
                maxLength={300}
                placeholder={t('For example, the current price')}
                onChange={(e) => setRequest(e.target.value)}
              />
            </label>
          )}
          {!url.trim() && !basket.length && <PresetFields open={(source) => open(source)} />}
          {found && (
            <PageSources
              found={found}
              canBrowse={Boolean(server.browser)}
              browse={() => void attempt(() => look(found.url, true, true))}
              use={useData}
            />
          )}
          {found && found.candidates.length > 0 && (
            <>
              <FoundNumbers
                key={found.url + (found.via ?? '')}
                query={request}
                setQuery={setRequest}
                found={found}
                relevance={relevance}
                kept={basket.length}
                selected={selected}
                change={(next, hint) => {
                  setSelected(next)
                  setHints((known) =>
                    Object.fromEntries(
                      next.flatMap((i) => {
                        const value = hint?.index === i ? hint : known[i]
                        return value ? [[i, value]] : []
                      }),
                    ),
                  )
                }}
                ask={server.agent ? (request) => askAgent(found, request) : undefined}
              />
              {selected.length > 0 && basket.length + selected.length < maxFields && (
                <button type="button" className="flat add-address" onClick={addAnother}>
                  <Plus />
                  {t('Add numbers from another address')}
                </button>
              )}
            </>
          )}
          {!custom && <PresetChoices matched={matched} fields={fields} change={setFields} />}
          {unavailable && <p className="hint">{t('Offline mode only has the preset samples.')}</p>}
          {(custom ? basket.length + selected.length : fields.length) > 1 && (
            <p className="hint">{t('You can group these values in the next step.')}</p>
          )}
          {!recovery && error && <Problem text={error} />}
          {!recovery && (
            <button
              className="primary wide"
              disabled={
                busy ||
                unavailable ||
                (!custom ? !fields.length : found ? !selected.length : !url.trim() && !onlyBasket)
              }
            >
              {busy && <RefreshCw className="spin" />}
              {busy
                ? t(
                    choosing
                      ? 'The AI is choosing what matters…'
                      : server.agent && found
                        ? 'The AI is writing the recipe…'
                        : 'Reading source…',
                  )
                : custom && !found && !onlyBasket
                  ? t('Suggest data')
                  : t('Review data')}
              {!busy && <ArrowRight />}
            </button>
          )}
        </fieldset>
      </form>
      {recovery && (
        <div hidden={reviewing}>
          <SourceAlternative
            recovery={recovery}
            onUse={useAlternative}
            original={() => void attempt(() => look(url, false, true))}
            busy={busy}
            error={error}
            clear={() => setError('')}
          />
        </div>
      )}
    </>
  )
}
