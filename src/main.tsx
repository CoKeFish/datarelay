import { useState, useRef, useEffect, useCallback, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import proof from '../contracts/deployments/settlement.json'
import bridge from '../contracts/deployments/bridge.json'
import weather from '../contracts/deployments/weather.json'
import bridgeTemplate from '../contracts/templates/bridge.json'
import weatherTemplate from '../contracts/templates/weather.json'
import { makeTemplate, parseTemplate, type Template } from './template'
import {
  Download,
  Braces,
  Plus,
  Search,
  SlidersHorizontal,
  ArrowUpRight,
  ChevronRight,
  ChevronDown,
  Link2,
  Globe2,
  Layers3,
  Activity,
  FlaskConical,
  BookOpen,
  X,
  ArrowRight,
  ArrowLeft,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Copy,
  Truck,
  Fuel,
  Sun,
  ShieldCheck,
  CheckCircle2,
  Info,
  ExternalLink,
  Clock3,
  Check,
  Database,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react'
import {
  sources,
  keys,
  choices,
  periods,
  intervalName,
  hostname,
  valueText,
  ODFL,
  EIA,
  type Key,
  type Reading,
} from './sources'
import {
  apiExample,
  endpoint,
  discover,
  snapshot,
  extractField,
  pathText,
  type ApiField,
  type Candidate,
  type Snapshot,
} from './api'
import { Brand, Chart } from './Relay'
import {
  readApi,
  validate,
  meta,
  type Origin,
  offline,
  storageKey,
  restore,
  makeFeed,
  read,
  quote,
  reason,
  seed,
  event,
  type Data,
  type Feed,
  type Log,
} from './engine'
import { Globe } from './Globe'
import { Landing } from './Landing'
import './style.css'
import './brand.css'

type Page = 'Overview' | 'Oracles' | 'Activity' | 'Playground'
type Modal = 'new' | 'detail' | 'docs' | 'delete' | 'reset' | 'proof' | null
const links = [
  ['Oracles', Layers3],
  ['Activity', Activity],
  ['Playground', FlaskConical],
] as const
const stamp = (t: number) =>
  new Date(t).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
const shortDate = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
const relative = (t: number) => {
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000))
  return s < 10
    ? 'Just now'
    : s < 60
      ? s + 's ago'
      : s < 3600
        ? Math.floor(s / 60) + 'm ago'
        : s < 86400
          ? Math.floor(s / 3600) + 'h ago'
          : Math.floor(s / 86400) + 'd ago'
}
function badge(f: Feed) {
  return f.error ? 'Blocked' : f.paused ? 'Paused' : 'Active'
}
function Status({ feed }: { feed: Feed }) {
  const label = badge(feed)
  return (
    <span className={'status ' + label}>
      <i />
      {label}
    </span>
  )
}
function Mark({ k }: { k: Feed['key'] }) {
  return (
    <span className={'source-mark ' + k} aria-hidden="true">
      {k === 'api' ? (
        <Braces />
      ) : k === 'xlm' ? (
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.6" width="27">
          <path d="M5.5 16.5A10.5 10.5 0 0 1 22 7.4M26.5 15.5A10.5 10.5 0 0 1 10 24.6M1 19 31 4M1 28 31 13" />
        </svg>
      ) : k === 'eur' ? (
        <svg viewBox="0 0 32 32" width="31">
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d="M16 3l.55 1.55 1.75.1-1.37 1 .45 1.65L16 6.35l-1.38.95.45-1.65-1.37-1 1.75-.1Z"
              fill="#ffdb63"
              transform={'rotate(' + i * 30 + ' 16 16)'}
            />
          ))}
        </svg>
      ) : k === 'temp' ? (
        <Sun size={23} />
      ) : k === 'container' || k === 'ltl' ? (
        <Truck size={22} />
      ) : (
        <Fuel size={21} />
      )}
    </span>
  )
}
function Val({ k, n, unit }: { k: Feed['key']; n: number; unit?: string }) {
  if (k === 'api')
    return (
      <span className="val json-value" title={String(n)}>
        {n}
        {unit && <small>{unit}</small>}
      </span>
    )
  return (
    <span className="val">
      {k === 'xlm' || k === 'diesel' || k === 'gas' ? '$' : ''}
      {valueText(k, n)}
      {sources[k].unit === '%' ? '%' : k === 'temp' ? '°C' : ''}
      {k === 'eur' ? (
        <small> USD</small>
      ) : k === 'diesel' || k === 'gas' ? (
        <small> /gal</small>
      ) : null}
    </span>
  )
}
function ModalBox({
  children,
  close,
  title,
}: {
  children: ReactNode
  close: () => void
  title: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Evidence({ r, k, api }: { r: Reading; k: Feed['key']; api?: ApiField }) {
  const info = k === 'api' ? { url: api!.url, org: new URL(api!.url).hostname } : sources[k]
  return (
    <div className="evidence">
      <div className="between">
        <strong>Source evidence</strong>
        <span className={'tag ' + (r.sample ? '' : 'teal')}>
          {r.sample ? 'Sample' : api ? 'API response' : 'Web reading'}
        </span>
      </div>
      <a className="source-link" href={info.url} target="_blank" rel="noreferrer">
        {info.org} <ExternalLink size={13} />
      </a>
      <code>{r.evidence}</code>
      {r.start && r.end && (
        <p>
          Applies {shortDate(r.start)} – {shortDate(r.end)}
        </p>
      )}
      {r.sourceDate && <p>Source date · {shortDate(r.sourceDate)}</p>}
      {r.hash && (
        <details>
          <summary>Evidence hash · SHA-256</summary>
          <code>{r.hash}</code>
        </details>
      )}
    </div>
  )
}
type Draft = { source: Key | ApiField; reading: Reading; name: string }
function Builder({ initial, add }: { initial: string; add: (feeds: Feed[]) => void }) {
  const [url, setUrl] = useState(initial),
    matched = choices(url)
  const [api, setApi] = useState(Boolean(initial.trim() && !matched.length))
  const [fields, setFields] = useState<Key[]>(matched.slice(0, 1))
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState('')
  const [frequency, setFrequency] = useState(60)
  const [sampleMode, setSampleMode] = useState(offline)
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [response, setResponse] = useState<Snapshot>()
  const [query, setQuery] = useState('')
  function select(text: string, custom = api) {
    setUrl(text)
    setFields(choices(text).slice(0, 1))
    setApi(custom)
    setErr('')
    setCandidates([])
    setSelected([])
    setResponse(undefined)
    setQuery('')
    setSampleMode(offline)
  }
  async function review(e: FormEvent) {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      if (api) {
        if (!response) {
          const clean = endpoint(url.trim())
          const data = await snapshot(clean, sampleMode)
          const list = discover(clean, data.body)
          if (!list.length)
            throw Error(
              'No supported numbers found. Choose JSON with numeric fields up to six decimal places.',
            )
          setCandidates(list)
          setResponse(data)
          setSelected(
            clean === apiExample
              ? list.flatMap((c, i) => (c.api.path[0] === 'rates' ? [i] : []))
              : list.length === 1
                ? [0]
                : [],
          )
          return
        }
        if (!selected.length) throw Error('Select at least one field.')
        const rows = await Promise.all(
          selected.map(async (i) => {
            const source = candidates[i].api
            const reading = await extractField(source, response)
            validate('api', reading)
            const name =
              source.url === apiExample && source.path[0] === 'rates'
                ? 'USD / ' + source.path.at(-1)
                : source.path.join('.').slice(-50) || new URL(source.url).hostname.slice(0, 50)
            return { source, reading, name }
          }),
        )
        setDrafts(rows)
        setFrequency(60)
      } else {
        if (!fields.length)
          throw Error('Choose a preset and at least one field, or switch to JSON API.')
        const rows = await Promise.all(
          fields.map(async (source) => ({
            source,
            reading: await read(source, sampleMode),
            name: sources[source].name,
          })),
        )
        setDrafts(rows)
        setFrequency(sources[fields[0]].interval)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not read this source.')
    } finally {
      setBusy(false)
    }
  }
  function edit(index: number, patch: Partial<Draft>) {
    setDrafts((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }
  const valid =
    drafts.every((row) => row.name.trim()) &&
    new Set(drafts.map((row) => row.name.trim())).size === drafts.length
  return (
    <>
      <div className="steps">
        <span className="current">01　Source</span>
        <b />
        <span className={drafts.length ? 'current' : ''}>02　Review & create</span>
      </div>
      {!drafts.length ? (
        <form onSubmit={review}>
          <fieldset disabled={busy}>
            <div className="source-mode">
              <button
                type="button"
                aria-pressed={!api}
                onClick={() => select(api ? '' : url, false)}
              >
                <Globe2 />
                Presets
              </button>
              <button
                type="button"
                aria-pressed={api}
                onClick={() => select(!api && matched.length ? '' : url, true)}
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
                  onChange={(e) => select(e.target.value)}
                />
              </div>
            </label>
            {api ? (
              <>
                <div className="api-caption between">
                  <button type="button" className="flat" onClick={() => select(apiExample, true)}>
                    Try exchange rates <ArrowUpRight />
                  </button>
                  <small>GET · JSON</small>
                </div>
                {!response && (
                  <p className="hint">
                    Public HTTPS only. The API must allow browser requests (CORS). Never paste
                    credentials. Approved URLs are saved in this browser.
                  </p>
                )}
                {response && (
                  <>
                    <div className="between picker-title">
                      <strong>Numeric fields</strong>
                      <small>{selected.length} of 8 selected</small>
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
                      {candidates.map(
                        ({ api: field, value }, i) =>
                          pathText(field.path).toLowerCase().includes(query.toLowerCase()) && (
                            <label className="check-label" key={i}>
                              <input
                                type="checkbox"
                                checked={selected.includes(i)}
                                disabled={!selected.includes(i) && selected.length >= 8}
                                onChange={(e) =>
                                  setSelected(
                                    e.target.checked
                                      ? [...selected, i]
                                      : selected.filter((v) => v !== i),
                                  )
                                }
                              />
                              <code>{pathText(field.path)}</code>
                              <strong>{value}</strong>
                            </label>
                          ),
                      )}
                      {!candidates.some((c) =>
                        pathText(c.api.path).toLowerCase().includes(query.toLowerCase()),
                      ) && <p className="hint">No matching fields.</p>}
                    </div>
                    <p className="hint">
                      One oracle per selected field. Array positions follow their index. Showing up
                      to 100 numeric fields with up to six decimal places.
                    </p>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="small-title">Supported sources</div>
                <div className="options">
                  {keys.slice(0, 5).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={matched.includes(k) ? 'picked' : ''}
                      onClick={() => select(sources[k].url, false)}
                    >
                      <Mark k={k} />
                      {k === 'container'
                        ? 'Freight'
                        : k === 'diesel'
                          ? 'Fuel'
                          : k === 'eur'
                            ? 'FX'
                            : k === 'xlm'
                              ? 'Crypto'
                              : 'Weather'}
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
                            onChange={(e) =>
                              setFields(
                                e.target.checked ? [...fields, k] : fields.filter((v) => v !== k),
                              )
                            }
                          />
                          {sources[k].field} ({sources[k].unit})
                        </label>
                      ))}
                    </div>
                  </>
                )}
                {url.trim() && !matched.length && (
                  <button
                    type="button"
                    className="flat switch-api"
                    onClick={() => select(url, true)}
                  >
                    Use this URL as a JSON API <ArrowRight />
                  </button>
                )}
              </>
            )}
            {(!api || url === apiExample) && !response && (
              <label className="check-label">
                <input
                  type="checkbox"
                  disabled={offline}
                  checked={sampleMode}
                  onChange={(e) => {
                    setErr('')
                    setSampleMode(e.target.checked)
                  }}
                />
                Use a built-in sample{offline ? ' · Offline mode' : ''}
              </label>
            )}
            {offline && api && url !== apiExample && (
              <p className="hint">Offline mode supports the exchange rates example only.</p>
            )}
            {!api && (
              <p className="hint">
                Choose one or more fields from a supported page. Each field becomes a separate
                oracle.
              </p>
            )}
            {err && (
              <div className="notice error" role="alert">
                {err}
              </div>
            )}
            <button
              className="primary wide"
              disabled={
                busy ||
                Boolean(response && !selected.length) ||
                Boolean(api && offline && url !== apiExample)
              }
            >
              {busy ? (
                <>
                  <RefreshCw className="spin" />
                  Reading source…
                </>
              ) : (
                <>
                  {api && !response ? 'Inspect API' : 'Preview reading'} <ArrowRight />
                </>
              )}
            </button>
          </fieldset>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (valid)
              add(
                drafts.map((row) => makeFeed(row.source, row.name.trim(), frequency, row.reading)),
              )
          }}
        >
          {drafts.map(({ source, reading, name }, i) => {
            const origin: Origin =
              typeof source === 'string' ? { key: source } : { key: 'api', api: source }
            const info = meta(origin)
            return (
              <div className="review-row" key={i}>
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
                <div className={api ? 'two-field' : ''}>
                  <label>
                    Oracle name
                    <input
                      maxLength={50}
                      required
                      value={name}
                      onChange={(e) => edit(i, { name: e.target.value })}
                    />
                  </label>
                  {typeof source !== 'string' && (
                    <label>
                      Unit (optional)
                      <input
                        maxLength={10}
                        placeholder="USD, %, °C"
                        value={source.unit}
                        onChange={(e) => edit(i, { source: { ...source, unit: e.target.value } })}
                      />
                    </label>
                  )}
                </div>
              </div>
            )
          })}
          <label>
            Refresh every
            <select value={frequency} onChange={(e) => setFrequency(Number(e.target.value))}>
              {Object.entries(periods).map(([v, k]) => (
                <option key={v} value={v}>
                  {k === 'hour' ? '1 hour' : k === 'day' ? '24 hours' : k}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            {!valid
              ? 'Give each oracle a distinct name.'
              : drafts[0].reading.sample
                ? 'Samples replay the same example.'
                : 'Scheduled checks run while this dashboard is open.'}{' '}
            Local workspace only.
          </p>
          <div className="actions">
            <button type="button" onClick={() => setDrafts([])}>
              <ArrowLeft />
              Back
            </button>
            <button className="primary" disabled={!valid}>
              <Check />
              {drafts.length === 1 ? 'Approve & create' : 'Create ' + drafts.length + ' oracles'}
            </button>
          </div>
        </form>
      )}
    </>
  )
}
function LocalId({ id }: { id: string }) {
  const [label, setLabel] = useState('Copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      setLabel('Copied')
    } catch {
      setLabel('Select ID manually')
    }
  }
  return (
    <div className="local-id between">
      <small>
        Local oracle ID · <code>{id}</code>
      </small>
      <button className="flat" onClick={copy}>
        <Copy />
        {label}
      </button>
    </div>
  )
}
function Playground({
  data,
  id,
  record,
  openCreate,
  viewProof,
}: {
  data: Data
  id: string
  record: (e: Log, paid?: string) => void
  openCreate: () => void
  viewProof: () => void
}) {
  const list = data.feeds.filter(
    (f): f is Feed & { key: 'container' | 'ltl' } => f.key === 'container' || f.key === 'ltl',
  )
  const [selected, choose] = useState(id),
    feed = list.find((f) => f.id === selected) ?? list[0]
  const [shipment, setShip] = useState<Key>(feed?.key ?? 'container'),
    [date, setDate] = useState(feed?.readings[0].start ?? '2026-12-16')
  const [base, setBase] = useState('1000'),
    [order, setOrder] = useState('DR-1001'),
    [receipt, setReceipt] = useState<number>()
  if (!feed)
    return (
      <div className="empty">
        <Truck />
        Create a freight oracle to simulate a payment.
        <button className="primary" onClick={openCreate}>
          Create oracle
        </button>
      </div>
    )
  const r = feed.readings[0],
    done = data.paid.includes(order.trim()),
    cents = quote(feed, shipment, date, base, done, Date.now())
  function example(mode: 'category' | 'expired' | 'valid') {
    setReceipt(undefined)
    setShip(mode === 'category' ? (feed!.key === 'ltl' ? 'container' : 'ltl') : feed!.key)
    setDate(
      mode === 'expired'
        ? new Date(Date.parse(r.end!) + 86400000).toISOString().slice(0, 10)
        : r.start!,
    )
    let n = 1001
    while (data.paid.includes('DR-' + n)) n++
    setOrder('DR-' + n)
    setBase('1000')
  }
  const money = (cents: number) =>
    (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
    ' USDC'
  const run = () => {
    if (!order.trim()) return
    const value = quote(feed, shipment, date, base, data.paid.includes(order.trim()), Date.now())
    const result =
      value < 0 ? reason[value] : 'Simulated ' + money(value) + ' for ' + order.trim() + '.'
    setReceipt(value >= 0 ? value : undefined)
    record(
      event(
        feed,
        value < 0 ? 'Payment blocked' : 'Payment simulated',
        order.trim() + ' · ' + (value < 0 ? result : money(value)),
        value < 0 ? 'warn' : 'ok',
      ),
      value >= 0 ? order.trim() : undefined,
    )
  }
  return (
    <div className="play-grid">
      <section className="panel" onChange={() => setReceipt(undefined)}>
        <h3>
          <Truck />
          Freight order
        </h3>
        <label>
          Rate oracle
          <select value={feed.id} onChange={(e) => choose(e.target.value)}>
            {list.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} · {f.id.slice(-4)}
              </option>
            ))}
          </select>
        </label>
        <div className="two-field">
          <label>
            Order ID
            <input value={order} maxLength={38} onChange={(e) => setOrder(e.target.value)} />
          </label>
          <label>
            Base amount (USDC)
            <input inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} />
          </label>
        </div>
        <div className="two-field">
          <label>
            Shipment type
            <select value={shipment} onChange={(e) => setShip(e.target.value as Key)}>
              <option value="container">Container · 705</option>
              <option value="ltl">LTL</option>
            </select>
          </label>
          <label>
            Service date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <div className="examples">
          <span>Try</span>
          <button onClick={() => example('category')}>Wrong category</button>
          <button onClick={() => example('expired')}>Expired rate</button>
          <button onClick={() => example('valid')}>Valid order</button>
        </div>
        <button className="primary wide" disabled={!order.trim()} onClick={run}>
          <FlaskConical />
          {done ? 'Test duplicate payment' : 'Simulate payment'}
        </button>
      </section>
      <section className="panel">
        <h3>
          <ShieldCheck />
          Consumer checks
        </h3>
        <div className="metric">
          <div className="small-title">
            {receipt !== undefined ? 'Simulated surcharge' : 'Eligible surcharge'} ·{' '}
            {valueText(feed.key, r.value)}%
          </div>
          <div className="large">{money(receipt ?? Math.max(cents, 0))}</div>
        </div>
        <div
          aria-live="polite"
          className={'notice ' + (cents < 0 && receipt === undefined ? 'error' : '')}
        >
          {receipt !== undefined
            ? 'Payment simulated for ' +
              order.trim() +
              '. Try paying again to test duplicate protection.'
            : cents < 0
              ? reason[cents]
              : 'Ready to simulate. The rate applies to this order.'}
        </div>
        <Evidence r={r} k={feed.key} />
        <p className="hint">
          Rust runs in your browser. No wallet, on-chain transaction or real funds are involved.
        </p>
        <button className="wide" onClick={viewProof}>
          <ShieldCheck />
          View Testnet proof
          <ArrowRight />
        </button>
      </section>
    </div>
  )
}
function DownloadTemplate({ template }: { template: Template }) {
  return (
    <a
      className="source-link template-file"
      download={template.project + '.json'}
      href={
        'data:application/json;charset=utf-8,' +
        encodeURIComponent(JSON.stringify(template, null, 2) + '\n')
      }
    >
      <Download />
      Download Testnet template
    </a>
  )
}
function TemplateProof() {
  const [project, choose] = useState('bridge')
  const deployment = project === 'bridge' ? bridge : weather
  const template = parseTemplate(project === 'bridge' ? bridgeTemplate : weatherTemplate)
  const tx = deployment.transactions.at(-1)!
  const base = 'https://stellar.expert/explorer/testnet/'
  return (
    <div className="proof">
      <label>
        Deployed template
        <select value={project} onChange={(e) => choose(e.target.value)}>
          <option value="bridge">Freight · Registry and consumer</option>
          <option value="weather">Weather · Registry only</option>
        </select>
      </label>
      <div className="metric">
        <div className="small-title">Published readings · Ledger {tx.ledger}</div>
        {template.feeds.map((f) => {
          const r = Object.values(deployment.fields).find((row) => row.source === f.source)!
          return (
            <div className="between template-field" key={f.name}>
              <span>
                {sources[f.source].name}
                <small>
                  Feed #{r.id} · Sequence {r.seq}
                </small>
              </span>
              <Val k={f.source} n={Number(r.value) / 10 ** r.decimals} />
            </div>
          )
        })}
      </div>
      <div className="chain-links">
        {Object.entries(deployment.contracts).map(([key, c]) => (
          <a key={key} target="_blank" rel="noreferrer" href={base + 'contract/' + c.id}>
            <strong>{key === 'registry' ? 'Oracle Registry' : 'Freight Consumer'}</strong>
            <small>
              {c.id.slice(0, 6)}…{c.id.slice(-5)}
            </small>
            <ArrowUpRight />
          </a>
        ))}
        <a target="_blank" rel="noreferrer" href={base + 'tx/' + tx.hash}>
          <strong>Publication</strong>
          <small>View transaction</small>
          <ArrowUpRight />
        </a>
      </div>
      <DownloadTemplate template={template} />
      <p className="hint">
        Recorded Testnet snapshot. Deploy the template with the local CLI. Signing keys stay outside
        this browser.
      </p>
      <code className="deploy-command">
        npm run oracle:deploy -- contracts/templates/{project}.json
      </code>
    </div>
  )
}
function Proof() {
  const [templates, setTemplates] = useState(false)
  return (
    <>
      <div className="source-mode proof-switch">
        <button aria-pressed={!templates} onClick={() => setTemplates(false)}>
          Payment receipt
        </button>
        <button aria-pressed={templates} onClick={() => setTemplates(true)}>
          Templates
        </button>
      </div>
      {templates ? <TemplateProof /> : <PaymentProof />}
    </>
  )
}
function PaymentProof() {
  const { contracts, transactions: tx, payment, fields } = proof
  const xlm = (amount: string) =>
    (Number(amount) / 1e7).toLocaleString('en-US', { maximumFractionDigits: 7 })
  const explorer = 'https://stellar.expert/explorer/testnet/'
  const rows = [
    ['Oracle Registry', contracts.registry.id, 'Contract'],
    ['Freight Consumer', contracts.freight.id, 'Contract'],
    ['Three readings published', tx.publish.hash, 'Ledger ' + tx.publish.ledger],
    ['Surcharge transferred', tx.settle.hash, '+' + xlm(payment.amount) + ' XLM'],
    ['Duplicate rejected', tx.duplicate.hash, 'Error ' + tx.duplicate.contractError],
  ]
  return (
    <div className="proof">
      <p>
        Recorded on {new Date(Number(payment.settledAt) * 1000).toISOString().slice(0, 10)} ·
        Stellar Testnet
      </p>
      <div className="metric">
        <div className="small-title">Order #{payment.orderId} · Container freight</div>
        <div className="large">{xlm(payment.amount)} XLM</div>
        <p>
          {xlm(payment.base)} XLM × {fields.container.value.toFixed(2)}% · Test funds
        </p>
      </div>
      <div className="chain-links">
        {rows.map(([name, id, detail]) => (
          <a
            key={name}
            href={explorer + (id.length === 56 ? 'contract/' : 'tx/') + id}
            target="_blank"
            rel="noreferrer"
          >
            <strong>{name}</strong>
            <small>{detail}</small>
            <ArrowUpRight />
          </a>
        ))}
      </div>
      <div className="notice">
        The recipient balance stayed at {xlm(payment.afterDuplicate)} XLM after the second attempt.
      </div>
      <p className="hint">
        This receipt comes from a separate Testnet run. Playground simulations and new dashboard
        oracles stay local.
      </p>
    </div>
  )
}
function Docs() {
  return (
    <div className="docs">
      <p>
        DataRelay turns public web data into readings for Stellar applications. This workspace is a
        local prototype.
      </p>
      {[
        [
          Globe2,
          'Choose a source',
          'Choose preset fields or inspect a public HTTPS JSON API that permits browser requests. Each selected number becomes a local oracle. API units are labels you supply.',
        ],
        [
          ShieldCheck,
          'Check the evidence',
          'Review the extracted number, unit and source excerpt. Rust checks the range and pauses large changes. Evidence hashes identify the stored text, not the publisher.',
        ],
        [
          RefreshCw,
          'Keep it current',
          'Web readings refresh while this page is open. A failed check blocks the oracle until a successful retry. Sample oracles replay their fixed value.',
        ],
        [
          FlaskConical,
          'Try a payment',
          'In Playground, test a freight order with the wrong category, an expired rate or a repeated order ID. Only the surcharge is calculated.',
        ],
        [
          Database,
          'What is local',
          'Dashboard feeds, history and simulated payments stay in this browser. Initial trends are illustrative. Testnet proof shows a separate run of the two Soroban contracts.',
        ],
      ].map(([Icon, title, copy]) => {
        const Symbol = Icon as typeof Globe2
        return (
          <div key={String(title)}>
            <Symbol />
            <section>
              <strong>{String(title)}</strong>
              <p>{String(copy)}</p>
            </section>
          </div>
        )
      })}
      <a
        className="source-link"
        href="https://github.com/CoKeFish/datarelay"
        target="_blank"
        rel="noreferrer"
      >
        GitHub repository <ArrowUpRight />
      </a>
    </div>
  )
}

const routes: Record<Page, string> = {
  Overview: '#overview',
  Oracles: '#oracles',
  Activity: '#activity',
  Playground: '#playground',
}
function currentPage(): Page {
  return (Object.keys(routes) as Page[]).find((key) => location.hash === routes[key]) ?? 'Overview'
}

function App() {
  const [data, update] = useState<Data>(restore),
    [page, setPage] = useState<Page>(currentPage),
    [modal, show] = useState<Modal>(null)
  function go(next: Page) {
    if (location.hash !== routes[next]) history.pushState(null, '', routes[next])
    setPage(next)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const navigate = () => {
      show(null)
      setPage(currentPage())
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [])
  const [id, select] = useState(''),
    [url, setUrl] = useState('')
  const [query, search] = useState(''),
    [filter, setFilter] = useState('All'),
    [now, tick] = useState(Date.now)
  const [toast, message] = useState(''),
    [temporary, setTemporary] = useState(false)
  const pending = useRef(new Set<string>()),
    [busy, setBusy] = useState<string[]>([])
  const current = data.feeds.find((f) => f.id === id)
  const reading = current?.readings[0]
  const list = data.feeds.filter(
    (f) =>
      (filter === 'All' || badge(f) === filter) &&
      [f.name, f.api ? meta(f).org : hostname(f.key), meta(f).org, meta(f).field]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const start = (value: string) => {
    setUrl(value)
    show('new')
  }
  const details = (f: Feed) => {
    select(f.id)
    show('detail')
  }
  const close = () => show(null)
  const record = (e: Log, paid?: string) =>
    update((d) => ({
      ...d,
      logs: [e, ...d.logs].slice(0, 150),
      paid: paid ? [paid, ...d.paid] : d.paid,
    }))
  function add(feeds: Feed[]) {
    update((d) => ({
      ...d,
      feeds: [...feeds, ...d.feeds],
      logs: [
        ...feeds.map((f) =>
          event(
            f,
            'Oracle created',
            f.readings[0].sample ? 'Sample' : f.api ? 'API reading' : 'Web reading',
            'ok',
          ),
        ),
        ...d.logs,
      ].slice(0, 150),
    }))
    setFilter('All')
    search('')
    setUrl('')
    go('Oracles')
    if (feeds.length === 1) details(feeds[0])
    else {
      close()
      message(feeds.length + ' oracles created')
    }
  }
  function change(f: Feed, remove = false) {
    update((d) => ({
      ...d,
      feeds: remove
        ? d.feeds.filter((x) => x.id !== f.id)
        : d.feeds.map((x) => (x.id === f.id ? { ...x, paused: !x.paused } : x)),
      logs: [
        event(
          f,
          remove ? 'Oracle deleted' : f.paused ? 'Oracle resumed' : 'Oracle paused',
          f.api ? meta(f).org : hostname(f.key),
        ),
        ...d.logs,
      ].slice(0, 150),
    }))
    if (remove) {
      close()
      message('Oracle deleted')
    }
  }
  const refresh = useCallback(async (f: Feed, live = false) => {
    if (pending.current.has(f.id)) return
    pending.current.add(f.id)
    setBusy([...pending.current])
    const old = f.readings[0],
      replace = live && old.sample
    let next: Feed, log: Log
    try {
      const r =
        f.key === 'api'
          ? await readApi(f.api, !live && old.sample, replace ? undefined : old)
          : await read(f.key, !live && old.sample, replace ? undefined : old)
      next = {
        ...f,
        error: undefined,
        readings: [r, ...(replace ? [] : f.readings)].slice(0, 30),
        points: [...(replace ? [] : f.points), r.value].slice(-30),
      }
      log = event(
        f,
        r.sample ? 'Sample replayed' : 'Web reading accepted',
        (f.api ? String(r.value) : valueText(f.key, r.value)) + ' ' + meta(f).unit,
        'ok',
      )
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Reading failed.'
      next = { ...f, error }
      log = event(f, 'Reading blocked', error, 'warn')
    } finally {
      pending.current.delete(f.id)
      setBusy([...pending.current])
    }
    update((d) =>
      d.feeds.includes(f)
        ? {
            ...d,
            feeds: d.feeds.map((x) => (x === f ? next : x)),
            logs: [log, ...d.logs].slice(0, 150),
          }
        : d,
    )
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(data))
    } catch {
      setTemporary(true)
    }
  }, [data])
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 10000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    for (const f of data.feeds)
      if (!f.error && !f.paused && now - f.readings[0].time >= 60000 * f.interval) void refresh(f)
  }, [data.feeds, now, refresh])
  useEffect(() => {
    const t = setTimeout(() => message(''), 3000)
    return () => clearTimeout(t)
  }, [toast])

  return (
    <>
      {page === 'Overview' ? (
        <Landing
          launch={() => go('Oracles')}
          demo={() => go('Playground')}
          create={start}
          docs={() => show('docs')}
          proof={() => show('proof')}
        />
      ) : (
        <>
          <header>
            <div className="wrap bar">
              <button className="logo" aria-label="DataRelay home" onClick={() => go('Overview')}>
                <Brand size={34} />
                DataRelay
              </button>
              <nav>
                {links.map(([label, Icon]) => (
                  <button
                    key={label}
                    aria-current={page === label ? 'page' : undefined}
                    onClick={() => go(label)}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </nav>
              <div className="right">
                <button className="flat" onClick={() => show('docs')}>
                  <BookOpen />
                  Docs
                </button>
                <span className="environment">
                  <i />
                  {offline ? 'Offline' : 'Local sandbox'}
                </span>
                <span className="avatar" title="Equipo Dinamita">
                  ED
                </span>
              </div>
            </div>
          </header>
          <main className="wrap">
            {temporary && (
              <div className="notice error">
                Browser storage is unavailable. Changes may be lost on reload.
              </div>
            )}
            {page === 'Oracles' ? (
              <>
                <section className="hero">
                  <Globe compact />
                  <div className="hero-text">
                    <h1>
                      Turn web data into oracles<span>.</span>
                    </h1>
                    <p>Bring web pages and public APIs to Stellar without writing code.</p>
                    <form
                      className="url"
                      onSubmit={(e) => {
                        e.preventDefault()
                        start(url)
                      }}
                    >
                      <Link2 size={21} />
                      <input
                        aria-label="Source URL"
                        placeholder="Paste a URL..."
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                      />
                      <button className="primary">
                        <Plus size={18} />
                        Create oracle
                      </button>
                    </form>
                    <div className="examples">
                      <span>Try a source</span>
                      <button onClick={() => start(ODFL)}>
                        Freight rates
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(EIA)}>
                        Fuel prices
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(apiExample)}>
                        JSON API
                        <ArrowUpRight />
                      </button>
                    </div>
                  </div>
                </section>
                <div className="toolbar">
                  <h2>
                    My oracles <span className="count">{data.feeds.length}</span>
                  </h2>
                  <div className="tools">
                    <div className="input-wrap">
                      <Search />
                      <input
                        type="search"
                        placeholder="Search oracles..."
                        aria-label="Search oracles"
                        value={query}
                        onChange={(e) => search(e.target.value)}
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
                    <span>Oracle</span>
                    <span>Status</span>
                    <span>Latest value</span>
                    <span>Trend</span>
                    <span>Frequency</span>
                    <span>Updated</span>
                    <span />
                  </div>
                  {list.map((f) => (
                    <button key={f.id} className="row" onClick={() => details(f)}>
                      <span className="identity">
                        <Mark k={f.key} />
                        <span>
                          <strong>{f.name}</strong>
                          <small>
                            {f.api ? meta(f).org : hostname(f.key)}
                            {!f.readings[0].sample && <em>{f.api ? 'API' : 'Web'}</em>}
                          </small>
                        </span>
                      </span>
                      <span>
                        <Status feed={f} />
                      </span>
                      <Val unit={meta(f).unit} k={f.key} n={f.readings[0].value} />
                      <span>
                        {f.points.length > 1 ? (
                          <Chart points={f.points} color={f.paused ? '#8692a0' : meta(f).color} />
                        ) : (
                          <small>First reading</small>
                        )}
                      </span>
                      <span>
                        <Clock3 size={15} />
                        Every {intervalName(f.interval)}
                      </span>
                      <span title={stamp(f.readings[0].time)}>
                        {busy.includes(f.id) ? 'Checking…' : relative(f.readings[0].time)}
                      </span>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                  {!list.length && (
                    <div className="empty">
                      <Layers3 />
                      {data.feeds.length
                        ? 'No oracles match your search.'
                        : 'Create your first oracle above.'}
                      {!!data.feeds.length && (
                        <button
                          onClick={() => {
                            setFilter('All')
                            search('')
                          }}
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <footer>
                  <Info />
                  Initial values and trends are examples.{' '}
                  <button className="flat" onClick={() => show('docs')}>
                    How it works <ArrowUpRight />
                  </button>
                  <button className="flat proof-btn" onClick={() => show('proof')}>
                    <ShieldCheck />
                    Testnet proof
                  </button>
                </footer>
              </>
            ) : page === 'Activity' ? (
              <>
                <h1>Activity</h1>
                <p>Recent checks, changes and payment simulations in this browser.</p>
                <div className="table">
                  {data.logs.map((log, i) => (
                    <div className={'log ' + log.kind} key={i}>
                      {log.kind === 'ok' ? (
                        <CheckCircle2 />
                      ) : log.kind === 'warn' ? (
                        <TriangleAlert />
                      ) : (
                        <Activity />
                      )}
                      <div>
                        <strong>{log.title}</strong>
                        <small>{log.detail}</small>
                      </div>
                      <time>{stamp(log.time)}</time>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <h1>Playground</h1>
                <p>Test how a freight payment responds to a published fuel surcharge.</p>
                <Playground
                  data={data}
                  id={id}
                  record={record}
                  openCreate={() => start(ODFL)}
                  viewProof={() => show('proof')}
                />
              </>
            )}
          </main>
        </>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {modal === 'new' && (
        <ModalBox title="Create oracle" close={close}>
          <Builder initial={url} add={add} />
        </ModalBox>
      )}
      {modal === 'proof' && (
        <ModalBox title="Testnet proof" close={close}>
          <Proof />
        </ModalBox>
      )}
      {modal === 'docs' && (
        <ModalBox title="About DataRelay" close={close}>
          <Docs />
          <button className="wide" onClick={() => show('reset')}>
            <RotateCcw />
            Reset sandbox
          </button>
        </ModalBox>
      )}
      {modal === 'reset' && (
        <ModalBox title="Reset sandbox?" close={close}>
          <p>Replace your local oracles, history and payment records with the five examples?</p>
          <div className="actions">
            <button onClick={close}>Cancel</button>
            <button
              className="danger"
              onClick={() => {
                update(seed())
                select('')
                go('Oracles')
                setFilter('All')
                search('')
                setUrl('')
                close()
                message('Samples restored')
              }}
            >
              Reset sandbox
            </button>
          </div>
        </ModalBox>
      )}
      {modal === 'delete' && current && (
        <ModalBox title="Delete oracle?" close={close}>
          <p>
            Remove {current.name} and its readings from this browser? Activity and payment records
            will remain.
          </p>
          <div className="actions">
            <button onClick={() => show('detail')}>Cancel</button>
            <button className="danger" onClick={() => change(current, true)}>
              Delete oracle
            </button>
          </div>
        </ModalBox>
      )}
      {modal === 'detail' && current && reading && (
        <ModalBox title={current.name} close={close}>
          <div className="between">
            <Status feed={current} />
            <small>
              Every {intervalName(current.interval)} · {stamp(reading.time)}
            </small>
          </div>
          <div className="metric">
            <div className="small-title">
              {current.error ? 'Last accepted value' : meta(current).field}
            </div>
            <Val unit={meta(current).unit} k={current.key} n={reading.value} />
            {current.points.length > 1 && (
              <>
                <Chart points={current.points} color={meta(current).color} large />
                <small>
                  {reading.sample
                    ? 'Illustrative trend'
                    : current.points.length + ' recent readings'}
                </small>
              </>
            )}
          </div>
          {current.error && (
            <div className="notice error" role="alert">
              {current.error}
            </div>
          )}
          <Evidence api={current.api} k={current.key} r={reading} />
          <LocalId id={id} />
          {current.key !== 'api' && (
            <details className="template-details">
              <summary>Testnet deployment</summary>
              <p className="hint">
                Export this preset with default limits. The CLI reads the public source again before
                publication. Local readings and names stay in this browser.
              </p>
              <DownloadTemplate template={makeTemplate('oracle-' + current.key, [current.key])} />
            </details>
          )}
          <div className="actions">
            <button
              aria-label="Delete oracle"
              className="icon-btn red"
              disabled={busy.includes(id)}
              onClick={() => show('delete')}
            >
              <Trash2 />
            </button>
            <button disabled={busy.includes(id)} onClick={() => change(current)}>
              {current.paused ? (
                <>
                  <Play />
                  Resume
                </>
              ) : (
                <>
                  <Pause />
                  Pause
                </>
              )}
            </button>
            <button
              className="primary"
              disabled={current.paused || busy.includes(id)}
              onClick={() => refresh(current, !offline)}
            >
              <RefreshCw className={busy.includes(id) ? 'spin' : ''} />
              {busy.includes(id)
                ? 'Checking…'
                : offline
                  ? 'Replay sample'
                  : reading.sample
                    ? 'Fetch live'
                    : 'Refresh'}
            </button>
          </div>
          {meta(current).kind === 1 && (
            <button
              className="wide"
              onClick={() => {
                go('Playground')
                close()
              }}
            >
              <FlaskConical />
              Test in Playground
              <ArrowRight />
            </button>
          )}
        </ModalBox>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
