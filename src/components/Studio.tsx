import { useEffect, useState } from 'react'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  Copy as CopyGlyph,
  FileCheck2,
  Globe2,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react'
import { getLanguage, t, label, type Message } from '../i18n'
import { contractUrl, displayName, stamp, txUrl } from '../format'
import { fromServer, type Feed } from '../engine'
import { describeListed, type Directory, type Listed } from '../directory'
import { registryId } from '../chain'
import { savedTestAddress, testAccount } from '../testnet'
import {
  buildPolicy,
  currentVotes,
  draftOf,
  evidence,
  example,
  fixed,
  formatFixed,
  obstruction,
  studioHash,
  studioId,
  target,
  toListed,
  validId,
  type Draft,
  type Snapshot,
  type Source,
} from '../studio'
import { configurePolicy, loadSource, loadStudio, signVote } from '../studio-chain'

const sections = [
  ['Overview', Activity],
  ['Sources', Globe2],
  ['Consensus', Users],
  ['Rules', SlidersHorizontal],
  ['History', History],
] as const
type Tab = (typeof sections)[number][0]
const short = (s: string) => s.slice(0, 6) + '…' + s.slice(-5)
function describeSource(row: Listed) {
  const info = describeListed(row, getLanguage())
  // A custom rule may reuse a preset category without using the preset website.
  if (row.category !== 'web' && info.url !== row.source)
    return { title: row.category, host: row.source, url: '' }
  return info
}
const description = (s: Source) => describeSource(toListed(s))
const unit = (s: Source) =>
  (({ percent: '%', unitless: '', celsius: '°C', usd_gal: 'USD/gal' }) as Record<string, string>)[
    s.feed.rule.unit
  ] ?? s.feed.rule.unit
const rendered = (s: Source) =>
  s.reading ? formatFixed(s.reading.value, s.feed.rule.decimals) + ' ' + unit(s) : '—'
const acct = () => {
  try {
    return savedTestAddress() ?? ''
  } catch {
    return ''
  }
}
const issue = {
  sources: 'Choose distinct sources with the same category, unit and precision.',
  limits: 'Check the limits, tolerance and decimal places.',
  time: 'Use whole seconds. The time gap cannot exceed the maximum age.',
  votes: 'Use distinct Stellar accounts and a majority of at least two.',
  unavailable: 'A reading is missing, paused or too old.',
  range: 'The primary value is outside the allowed range.',
  changed: 'A source rule changed. Review the new rule before saving.',
  skew: 'The readings are too far apart in time.',
  period: 'The service periods differ.',
  tolerance: 'The difference exceeds the tolerance.',
} as const satisfies Record<string, Message>
function Copy({ text }: { text: string }) {
  const [done, set] = useState(false)
  return (
    <button
      className="flat"
      title={t('Copy')}
      aria-label={t('Copy')}
      onClick={() =>
        void navigator.clipboard
          .writeText(text)
          .then(() => {
            set(true)
            setTimeout(() => set(false), 1800)
          })
          .catch(() => window.prompt(t('Copy'), text))
      }
    >
      {done ? <Check /> : <CopyIcon />}
    </button>
  )
}
function CopyIcon() {
  return <CopyGlyph size={16} />
}
function AddressLine({ title, address }: { title: string; address: string }) {
  return (
    <div className="studio-address">
      <span>{title}</span>
      <code title={address}>{short(address)}</code>
      <Copy text={address} />
    </div>
  )
}
function SourceRow({ item, remove }: { item: Source; remove?: () => void }) {
  const a = description(item)
  return (
    <div className="studio-source">
      <div>
        <b>
          #{item.id} · {label(a.title)}
        </b>
        {a.url ? (
          <a href={a.url} rel="noreferrer" target="_blank">
            {a.host}
            <ArrowUpRight />
          </a>
        ) : (
          <small>{a.host || item.feed.rule.source}</small>
        )}
        <small>
          {item.reading
            ? stamp(Number(item.reading.observed_at) * 1000)
            : t('No current reading on Testnet')}
        </small>
      </div>
      <div>
        <strong>{rendered(item)}</strong>
        <small>
          v{item.feed.version} · {t('Sequence')} {String(item.feed.seq)}
        </small>
      </div>
      {remove && (
        <button className="flat" onClick={remove} aria-label={t('Remove source')}>
          <Trash2 />
        </button>
      )}
    </div>
  )
}
function choices(feeds: Feed[], directory: Listed[], id: string) {
  const all = new Map<string, string>([[example.id, 'XLM / USD · Coinbase']])
  for (const row of directory) {
    const info = describeSource(row)
    all.set(String(row.id), label(info.title) + ' · ' + info.host)
  }
  for (const f of feeds) if (f.chain?.registry === registryId) all.set(f.chain.id, displayName(f))
  if (!all.has(id)) all.set(id, t('Oracle'))
  return Array.from(all, ([key, title]) => (
    <option value={key} key={key}>
      #{key} · {title}
    </option>
  ))
}
type Props = { feeds: Feed[]; now: number; create: () => void }
export function Studio({ feeds, now, create }: Props) {
  const [address, setAddress] = useState(acct)
  const [active, setActive] = useState(() => {
    const chosen = target(location.hash)
    return { ...chosen, owner: chosen.owner || address }
  })
  const [directory, setDirectory] = useState<Listed[]>([])
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [revision, reload] = useState(0)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState(false)
  const [receipt, setReceipt] = useState('')
  const [dirty, setDirty] = useState(false)
  const [tab, section] = useState<Tab>('Overview')
  const [checking, setChecking] = useState(false)
  const [lookup, setLookup] = useState('')
  const [every, setEvery] = useState(0)
  const [observed, setObserved] = useState<
    { time: number; value: string; reason?: Message; seq: string }[]
  >([])
  const { id, owner } = active
  function change(nextId: string, nextOwner: string, tx = '', nextTab: Tab = 'Overview') {
    if (dirty && (!tx || tx === receipt) && !window.confirm(t('Discard unsaved policy changes?')))
      return
    history.replaceState(null, '', studioHash(nextId, nextOwner))
    if (nextId !== id || nextOwner !== owner) setObserved([])
    setActive({ id: nextId, owner: nextOwner })
    setSnapshot(undefined)
    setError(false)
    setReceipt(tx)
    setDirty(false)
    setLookup('')
    section(nextTab)
    reload((n) => n + 1)
  }
  useEffect(() => {
    let current = true
    void fromServer<Directory>('directory', 60000)
      .then((d) => {
        if (current && d.registry === registryId) setDirectory(d.feeds)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [])
  useEffect(() => {
    let current = true
    void loadStudio(id, owner)
      .then((s) => {
        if (current) {
          const policy = s.config?.policy
          const problem = policy
            ? obstruction(policy, s.sources, Math.floor(s.checked / 1000))
            : undefined
          const reason: Message | undefined = problem
            ? issue[problem]
            : !policy
              ? 'Preview'
              : s.accepted
                ? 'Accepted'
                : policy.threshold
                  ? 'Awaiting votes'
                  : 'Blocked'
          setObserved((list) =>
            [
              {
                time: s.checked,
                value: rendered(s.sources[0]),
                reason,
                seq: String(s.sources[0].feed.seq),
              },
              ...list,
            ].slice(0, 16),
          )
          setSnapshot(s)
        }
      })
      .catch(() => {
        if (current) setError(true)
      })
    return () => {
      current = false
    }
  }, [id, owner, revision])
  useEffect(() => {
    if (!every || dirty || pending || !snapshot || tab === 'Consensus' || error) return
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setSnapshot(undefined)
      reload((n) => n + 1)
    }, every * 1000)
    return () => clearInterval(timer)
  }, [every, dirty, pending, snapshot, tab, error])
  const sample = id === example.id && owner === example.owner
  const readonly = Boolean(owner && owner !== address)
  async function identify() {
    setPending(true)
    try {
      const signer = await testAccount()
      setChecking(false)
      setAddress(signer.publicKey)
    } catch {
      setChecking(true)
    } finally {
      setPending(false)
    }
  }
  return (
    <section className="studio">
      <div className="studio-heading">
        <div>
          <h1>Oracle Studio</h1>
          <p>{t('Decide which readings your contract can use.')}</p>
        </div>
        <a className="studio-link" href={contractUrl(studioId)} target="_blank" rel="noreferrer">
          <ShieldCheck />
          Stellar Testnet · {short(studioId)}
          <ArrowUpRight />
        </a>
      </div>
      <div className="studio-select">
        <label>
          {t('Oracle')}
          <select disabled={pending} value={id} onChange={(e) => change(e.target.value, address)}>
            {choices(feeds, directory, id)}
          </select>
        </label>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (validId(lookup)) change(lookup, address)
          }}
        >
          <label>
            {t('Open by ID')}
            <input
              inputMode="numeric"
              placeholder="#208"
              value={lookup}
              onChange={(e) => setLookup(e.target.value.replace(/^#/, ''))}
            />
          </label>
          <button disabled={pending || !validId(lookup)} aria-label={t('Open by ID')}>
            <ArrowRight />
          </button>
        </form>
        <button disabled={pending} onClick={() => change(id, owner, receipt, tab)}>
          <RefreshCw />
          {t('Refresh')}
        </button>
        {!sample && (
          <button
            className="flat"
            disabled={pending}
            onClick={() => change(example.id, example.owner)}
          >
            {t('Testnet example')}
          </button>
        )}
      </div>
      {receipt && (
        <div className="notice" role="status">
          <Check /> {t('Confirmed on Testnet')}{' '}
          <a target="_blank" rel="noreferrer" href={txUrl(receipt)}>
            {t('View transaction')} ↗
          </a>
        </div>
      )}
      {error ? (
        <div className="notice error" role="alert">
          {t('Could not read this oracle. Check its ID or retry.')}{' '}
          <button onClick={() => change(id, owner)}>{t('Retry')}</button>
        </div>
      ) : !snapshot ? (
        <div className="studio-loading" role="status">
          <RefreshCw className="spin" />
          {t('Reading the registry…')}
        </div>
      ) : (
        <Editor
          key={snapshot.checked}
          {...{
            id,
            owner,
            snapshot,
            now,
            address,
            directory,
            readonly,
            sample,
            tab,
            section,
            dirty,
            pending,
            setPending,
            create,
            identify,
            every,
            setEvery,
            observed,
          }}
          dirtyChange={setDirty}
          mine={() => change(id, address, '', 'Sources')}
          saved={(who, tx) => {
            setAddress(acct())
            change(id, who, tx, 'Overview')
          }}
          reset={() => change(id, owner, '', tab)}
        />
      )}
      {checking && <p role="alert">{t('Could not prepare the test account. Try again.')}</p>}
    </section>
  )
}

type EditorProps = {
  every: number
  setEvery: (seconds: number) => void
  observed: { time: number; value: string; reason?: Message; seq: string }[]
  id: string
  owner: string
  snapshot: Snapshot
  now: number
  address: string
  directory: Listed[]
  readonly: boolean
  sample: boolean
  tab: Tab
  section: (tab: Tab) => void
  dirty: boolean
  pending: boolean
  setPending: (b: boolean) => void
  create: () => void
  identify: () => void
  dirtyChange: (b: boolean) => void
  mine: () => void
  saved: (owner: string, tx: string) => void
  reset: () => void
}
function Editor({
  every,
  setEvery,
  observed,
  id,
  owner,
  snapshot: s,
  now,
  address,
  directory,
  readonly,
  sample,
  tab,
  section,
  dirty,
  pending,
  setPending,
  create,
  identify,
  dirtyChange,
  mine,
  saved,
  reset,
}: EditorProps) {
  const [draft, setDraft] = useState(() => draftOf(s))
  const [sources, setSources] = useState(s.sources)
  const [ref, setRef] = useState('')
  const [error, fail] = useState<Message>()
  const [attested, setAttested] = useState('')
  const [first] = sources
  const { config, history } = s
  const before = config?.revision ?? 0
  const p = buildPolicy(draft, sources)
  const problem =
    typeof p === 'string'
      ? p
      : obstruction(dirty || !config ? p : config.policy, sources, Math.floor(now / 1000))
  const votes = dirty ? [] : currentVotes(s)
  const accepted = !problem && !dirty && s.accepted && s.accepted.seq === first.reading?.seq
  const threshold = draft.threshold
  const count = threshold ? votes.length + ' / ' + draft.publishers.length : t('Off')
  const kind = threshold ? 'Consensus' : sources.length > 1 ? 'Verified' : 'Basic'
  const options = directory.filter(
    (f) =>
      f.category === first.feed.rule.category &&
      f.unit === first.feed.rule.unit &&
      !sources.some((src) => src.feed.rule.source === f.source),
  )
  const canVote = Boolean(
    !dirty &&
    config &&
    address &&
    draft.publishers.includes(address) &&
    !votes.includes(address) &&
    votes.length < threshold &&
    !problem,
  )
  const locked = readonly || pending
  function edit(patch: Partial<Draft>) {
    if (locked) return
    fail(undefined)
    setDraft({ ...draft, ...patch })
    dirtyChange(true)
  }
  function references(next: Source[]) {
    setSources(next)
    edit({ references: next.slice(1).map((r) => r.id) })
  }
  async function add() {
    if (!validId(ref)) return
    setPending(true)
    fail(undefined)
    try {
      const next = await loadSource(ref)
      const r = next.feed.rule,
        f = first.feed.rule
      if (
        sources.some((s) => s.feed.rule.source === r.source) ||
        f.category !== r.category ||
        f.unit !== r.unit ||
        f.decimals !== r.decimals
      )
        fail(issue.sources)
      else {
        references([...sources, next])
        setRef('')
      }
    } catch {
      fail('Could not read this oracle. Check its ID or retry.')
    } finally {
      setPending(false)
    }
  }
  async function submit(vote: boolean) {
    if (typeof p === 'string' || pending) return
    setPending(true)
    fail(undefined)
    try {
      if (vote && canVote) {
        const { hash } = await signVote(owner, address, s)
        saved(owner, hash)
      } else if (!vote && !readonly) {
        const who = address || (await testAccount()).publicKey
        const { hash } = await configurePolicy(who, before, p)
        saved(who, hash)
      }
    } catch {
      fail('Testnet did not confirm the change. Check the account and refresh before retrying.')
    } finally {
      setPending(false)
    }
  }
  const status = problem
    ? 'Blocked'
    : dirty
      ? 'Draft'
      : !config
        ? 'Preview'
        : accepted
          ? 'Accepted'
          : votes.length < threshold
            ? 'Awaiting votes'
            : 'Refresh needed'
  const field = (name: 'age' | 'skew' | 'minimum' | 'maximum' | 'tolerance', title: Message) => (
    <label>
      {t(title)}
      <input
        inputMode="decimal"
        disabled={locked}
        maxLength={60}
        value={draft[name]}
        onChange={(e) => edit({ [name]: e.target.value })}
      />
    </label>
  )
  const publicKey = (i: number, v: string) =>
    edit({ publishers: draft.publishers.map((a, n) => (i === n ? v.trim() : a)) })
  function members(next: string[]) {
    edit({
      publishers: next,
      threshold: next.length
        ? Math.max(Math.floor(next.length / 2) + 1, Math.min(threshold, next.length))
        : 0,
    })
  }
  return (
    <>
      <div className="studio-sections" role="group" aria-label="Oracle Studio">
        {sections.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              section(name)
              fail(undefined)
            }}
          >
            <Icon />
            {t(name)}
          </button>
        ))}
      </div>
      <div className="studio-grid">
        <section className="studio-sheet">
          <div className="studio-intro">
            <div>
              <span className="small-title">
                {sample ? t('Testnet example') : readonly ? t('Public policy') : t('My policy')} ·{' '}
                {before ? 'v' + before : t('Not saved')}
                {dirty ? ' · ' + t('Draft') : ''}
              </span>
              <h2>{tab === 'Overview' ? label(description(first).title) : t(tab)}</h2>
            </div>
            <span className="studio-level">{t(kind)}</span>
          </div>
          {tab === 'Overview' && (
            <>
              <div className="studio-reading">
                <strong>{rendered(first)}</strong>
                <div>
                  {t('Primary reading')} · #{id}
                  <small>
                    {first.reading
                      ? stamp(Number(first.reading.observed_at) * 1000)
                      : t('No current reading on Testnet')}
                  </small>
                </div>
              </div>
              <div className="studio-list">
                {sources.map((s) => (
                  <SourceRow item={s} key={s.id} />
                ))}
              </div>
              <button className="studio-next" onClick={() => section('Consensus')}>
                <Users />
                {t('Publisher votes')}
                <b>{count}</b>
                <ChevronRight />
              </button>
              <button className="studio-next" onClick={() => section('Rules')}>
                <Clock3 />
                {t('Maximum age')}
                <b>{draft.age} s</b>
                <ChevronRight />
              </button>
              {config && owner && (
                <div className="studio-call">
                  <span>{t('Read from the Studio contract')}</span>
                  <code>
                    get_latest({owner}, {id}, {config.revision})
                  </code>
                  <Copy text={'get_latest(' + owner + ', ' + id + ', ' + config.revision + ')'} />
                </div>
              )}
            </>
          )}
          {tab === 'Sources' && (
            <>
              <p>
                {t(
                  'Compare the same measurement across registered feeds. Check units, market and location before adding a source.',
                )}
              </p>
              <div className="studio-list">
                {sources.map((item, i) => (
                  <SourceRow
                    item={item}
                    key={item.id}
                    remove={
                      i && !locked ? () => references(sources.filter((x) => x !== item)) : undefined
                    }
                  />
                ))}
              </div>
              {!readonly && sources.length < 3 && (
                <div className="studio-add">
                  {options.length === 0 && (
                    <small>
                      {t(
                        'No matching reference listed. Enter an oracle ID or create a compatible oracle.',
                      )}
                    </small>
                  )}
                  {options.length > 0 && (
                    <label>
                      {t('Reference oracle')}
                      <select
                        disabled={pending}
                        value={options.some((f) => String(f.id) === ref) ? ref : ''}
                        onChange={(e) => setRef(e.target.value)}
                      >
                        <option value="">{t('Choose a source')}</option>
                        {options.map((f) => (
                          <option key={f.id} value={f.id}>
                            #{f.id} · {describeSource(f).title} · {describeSource(f).host}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="studio-inline">
                    <label>
                      {t('Reference ID')}
                      <input
                        inputMode="numeric"
                        placeholder="#"
                        value={ref}
                        disabled={pending}
                        onChange={(e) => setRef(e.target.value.replace(/^#/, ''))}
                      />
                    </label>
                    <button onClick={add} disabled={pending || !validId(ref)}>
                      <Plus />
                      {t('Add source')}
                    </button>
                  </div>
                  <button className="flat" disabled={pending || dirty} onClick={create}>
                    {t('Create oracle')} <ArrowUpRight />
                  </button>
                </div>
              )}
              {sources.length > 1 && (
                <div className="studio-fields">
                  {field('tolerance', 'Maximum difference in source units')}
                  {field('skew', 'Maximum time gap (seconds)')}
                </div>
              )}
            </>
          )}
          {tab === 'Consensus' && (
            <>
              <p>
                {t(
                  'Each publisher signs the same value, policy version and source sequences. A new reading starts a new round.',
                )}
              </p>
              {draft.publishers.map((a, i) => (
                <div key={i} className="studio-voter">
                  <label>
                    {t('Publisher')} {i + 1}{' '}
                    {votes.includes(a) && <span className="studio-ok">✓ {t('Signed')}</span>}
                    <input
                      disabled={locked}
                      placeholder="G…"
                      value={a}
                      maxLength={56}
                      onChange={(e) => publicKey(i, e.target.value)}
                    />
                  </label>
                  {readonly ? (
                    <Copy text={a} />
                  ) : (
                    <button
                      className="flat"
                      disabled={locked}
                      aria-label={t('Remove publisher')}
                      onClick={() =>
                        members(
                          draft.publishers.length <= 2
                            ? []
                            : draft.publishers.filter((_, n) => n !== i),
                        )
                      }
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              ))}
              {!readonly && draft.publishers.length < 7 && (
                <button
                  onClick={() =>
                    members(draft.publishers.length ? [...draft.publishers, ''] : [address, '', ''])
                  }
                  disabled={locked}
                >
                  <Plus />
                  {t('Add publishers')}
                </button>
              )}
              {draft.publishers.length > 0 && (
                <label>
                  {t('Required votes')}
                  <select
                    disabled={locked}
                    value={threshold}
                    onChange={(e) => edit({ threshold: Number(e.target.value) })}
                  >
                    {draft.publishers
                      .map((_, i) => i + 1)
                      .filter((v) => v > draft.publishers.length / 2)
                      .map((v) => (
                        <option key={v} value={v}>
                          {v} / {draft.publishers.length}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {canVote && (
                <div className="studio-approve">
                  <SourceRow item={first} />
                  <label>
                    {t('Enter the value you independently observed')}
                    <input
                      disabled={pending}
                      inputMode="decimal"
                      value={attested}
                      onChange={(e) => setAttested(e.target.value)}
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={
                      pending || fixed(attested, first.feed.rule.decimals) !== first.reading?.value
                    }
                    onClick={() => void submit(true)}
                  >
                    {t('Sign vote on Testnet')}
                  </button>
                </div>
              )}
            </>
          )}
          {tab === 'Rules' && (
            <>
              <p>
                {t(
                  'Set the range and expiry your contract accepts. These limits cannot extend registry freshness.',
                )}
              </p>
              <div className="studio-fields">
                {field('minimum', 'Minimum value')}
                {field('maximum', 'Maximum value')}
                {field('age', 'Maximum age (seconds)')}
                {sources.length > 1 && field('skew', 'Maximum time gap (seconds)')}
              </div>
              <p>
                {t('Registry age limit')} · {String(first.feed.rule.max_age)} s
              </p>
              <p>
                {t(
                  'Source updates follow the original oracle schedule. Saving changes the policy version and clears all votes.',
                )}
              </p>
            </>
          )}
          {tab === 'History' && (
            <>
              <h3>{t('Checks in this tab')}</h3>
              {observed.map((item) => (
                <div key={item.time} className="studio-entry">
                  <div>
                    <b>{item.value}</b> · {t('Sequence')} {item.seq}
                    <small>{stamp(item.time)}</small>
                  </div>
                  <span>{item.reason && t(item.reason)}</span>
                </div>
              ))}
              <h3>Stellar Testnet</h3>
              <p>{t('Latest 16 policy changes and signed votes recorded by Soroban.')}</p>
              {!history.length && <p>{t('No entries yet.')}</p>}
              {[...history].reverse().map((entry, i) => (
                <div className="studio-entry" key={i}>
                  <div>
                    <strong>
                      {entry.seq === 0n
                        ? t('Policy saved')
                        : t('Signed') + ' · ' + entry.votes + '/' + entry.threshold}
                    </strong>
                    <small>
                      {stamp(Number(entry.time) * 1000)} · v{entry.revision} · {short(entry.signer)}
                    </small>
                  </div>
                  {sample && evidence.at(-1 - i) && (
                    <a href={txUrl(evidence.at(-1 - i)!.hash)} target="_blank" rel="noreferrer">
                      {t('Transaction')} ↗
                    </a>
                  )}
                </div>
              ))}
            </>
          )}
        </section>
        <aside className="studio-side">
          <div className="studio-ticket">
            <div className="studio-status">
              <FileCheck2 />
              {t('Policy check')}
            </div>
            <strong className={problem ? 'studio-bad' : accepted ? 'studio-ok' : ''}>
              {t(status)}
            </strong>
            <p>
              {problem
                ? t(issue[problem])
                : accepted
                  ? t('Soroban returned the reading for this version.')
                  : dirty || !config
                    ? t('Preview only. Save a policy to check it on Stellar.')
                    : t('Only an approved reading is available to consumers.')}
            </p>
            <div className="studio-stat">
              <span>{t('Sources')}</span>
              <b>{sources.length}</b>
            </div>
            <div className="studio-stat">
              <span>{t('Publisher votes')}</span>
              <b>{count}</b>
            </div>
            {threshold > 0 && (
              <div className="studio-stat">
                <span>{t('Required votes')}</span>
                <b>{threshold}</b>
              </div>
            )}
            <small>
              {t('Last check')} · {stamp(s.checked)}
            </small>
            {sample && (
              <p className="studio-note">
                {t(
                  'Accepted while Coinbase and Bitstamp agree within 0.003 USD. History keeps the two votes it started with, from test accounts run by one operator. This example is read-only.',
                )}
              </p>
            )}
            {owner && <AddressLine title={t('Policy owner')} address={owner} />}
            {owner && config && (
              <div className="studio-address">
                <span>{t('Share policy link')}</span>
                <Copy text={location.origin + location.pathname + studioHash(id, owner)} />
              </div>
            )}
            {readonly ? (
              <button disabled={pending} className="primary wide" onClick={mine}>
                {t('Open my policy')} <ArrowRight />
              </button>
            ) : (
              <>
                <p>
                  {t(
                    'This policy belongs to your browser test account. The source oracle and existing payments stay unchanged.',
                  )}
                </p>
                <button
                  className="primary wide"
                  disabled={
                    pending ||
                    typeof p === 'string' ||
                    (!dirty && !!config && problem !== 'changed')
                  }
                  onClick={() => void submit(false)}
                >
                  {pending ? <RefreshCw className="spin" /> : <ShieldCheck />}
                  {t('Save on Testnet')}
                </button>
                {dirty && (
                  <button className="flat wide" disabled={pending} onClick={reset}>
                    {t('Discard changes')}
                  </button>
                )}
              </>
            )}
            {error && (
              <p className="notice error" role="alert">
                {t(error)}
              </p>
            )}
          </div>
          <div className="studio-account">
            <label>
              {t('Refresh this tab')}
              <select value={every} onChange={(e) => setEvery(Number(e.target.value))}>
                <option value={0}>{t('Manually')}</option>
                <option value={60}>1 min</option>
                <option value={300}>5 min</option>
              </select>
            </label>
            {every > 0 && <small>{t('Paused while editing, signing or viewing Consensus.')}</small>}
            {address ? (
              <AddressLine title={t('My test address')} address={address} />
            ) : (
              <button className="flat" disabled={pending} onClick={identify}>
                <KeyRound />
                {t('Get test address')}
              </button>
            )}
            <small>
              {t(
                'This device uses a disposable Testnet key, separate from your passkey. Never send real funds.',
              )}
            </small>
          </div>
        </aside>
      </div>
    </>
  )
}
