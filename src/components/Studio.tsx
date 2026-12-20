import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  Activity,
  ArrowRight,
  CircleCheck,
  CircleAlert,
  Undo2,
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
import { t, label, getLanguage, type Message } from '../i18n'
import { contractUrl, stamp, txUrl } from '../format'
import { fromServer, type Feed } from '../engine'
import { StudioPicker, describeSource, exchange } from './StudioPicker'
import { type Directory, type Listed } from '../directory'
import { registryId } from '../chain'
import { savedTestAddress, testAccount } from '../testnet'
import {
  buildPolicy,
  invalidFields,
  priceAsset,
  referenceIssue,
  largestGap,
  isAccount,
  type NumericField,
  currentVotes,
  draftOf,
  evidence,
  example,
  fixed,
  formatFixed,
  obstruction,
  readingIssues,
  studioHash,
  studioId,
  target,
  toListed,
  validId,
  type Draft,
  type ReadingIssue,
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
const fieldInfo = {
  tolerance: ['Sources', 'Allowed difference'],
  minimum: ['Rules', 'Minimum value'],
  maximum: ['Rules', 'Maximum value'],
  age: ['Rules', 'Maximum age (seconds)'],
  skew: ['Rules', 'Maximum time gap (seconds)'],
} as const satisfies Record<NumericField, readonly [Tab, Message]>
const short = (s: string) => s.slice(0, 6) + '…' + s.slice(-5)
const description = (s: Source) => describeSource(toListed(s))
const unit = (s: Source) =>
  (({ percent: '%', unitless: '', celsius: '°C', usd_gal: 'USD/gal' }) as Record<string, string>)[
    s.feed.rule.unit
  ] ?? s.feed.rule.unit
const localized = (s: string) =>
  getLanguage() === 'en' ? s.replace(',', '.') : s.replace('.', ',')
const amount = (value: bigint, source: Source, minPlaces = 0) =>
  localized(formatFixed(value, source.feed.rule.decimals, minPlaces)) + ' ' + unit(source)
const rendered = (s: Source) => (s.reading ? amount(s.reading.value, s) : '—')
function duration(value: string) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n <= 0) return value + ' s'
  return n % 3600 === 0 ? n / 3600 + ' h' : n % 60 === 0 ? n / 60 + ' min' : n + ' s'
}
function elapsed(seconds: bigint) {
  const hours = seconds / 3600n
  const minutes = (seconds / 60n) % 60n
  const rest = seconds % 60n
  return [hours && hours + '\u00a0h', minutes && minutes + '\u00a0min', rest && rest + '\u00a0s']
    .filter(Boolean)
    .join(' ')
}
function ReadingDetails({ issues }: { issues: ReadingIssue[] }) {
  return issues.map((item) => {
    const { id } = item
    if (item.kind === 'expired') {
      const key = item.registry
        ? 'Age {age} · Registry limit {limit}'
        : 'Age {age} · Policy limit {limit}'
      return (
        <p key={id}>
          <strong className="studio-bad">
            {t('The reading from oracle #{id} expired {excess} ago.', {
              id,
              excess: elapsed(item.excess),
            })}
          </strong>
          <small>{t(key, { age: elapsed(item.age), limit: elapsed(item.limit) })}</small>
        </p>
      )
    }
    const message = {
      paused: 'Oracle #{id} is paused.',
      missing: 'Oracle #{id} has no current reading.',
      version: 'Oracle #{id} has no reading for the current version.',
    } as const
    return <p key={id}>{t(message[item.kind], { id })}</p>
  })
}
function Comparison({ sources, limit }: { sources: Source[]; limit: string }) {
  const gap = largestGap(sources)
  if (gap === undefined) return null
  const first = sources[0]
  const tolerance = fixed(limit, first.feed.rule.decimals)
  const invalid = tolerance === undefined || tolerance < 0n
  return (
    <div className="studio-comparison">
      <div>
        <span>{t(sources.length === 2 ? 'Difference' : 'Largest difference')}</span>
        <b className={!invalid && gap > tolerance ? 'studio-bad' : ''}>{amount(gap, first, 6)}</b>
      </div>
      <div>
        <span>{t('Allowed difference')}</span>
        <b>{invalid ? '—' : amount(tolerance, first)}</b>
      </div>
    </div>
  )
}
function TimeGap({ sources, limit }: { sources: Source[]; limit?: string }) {
  const gap = largestGap(sources, 'observed_at')
  if (gap === undefined) return null
  return (
    <div className="studio-comparison studio-time-gap">
      <div>
        <span>{t('Observed time gap')}</span>
        <b className={limit && gap > BigInt(limit) ? 'studio-bad' : ''}>{duration(String(gap))}</b>
      </div>
      <div>
        <span>{t('Allowed time gap')}</span>
        <b>{limit ? duration(limit) : '—'}</b>
      </div>
    </div>
  )
}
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
  unavailable: 'A required reading is unavailable.',
  range: 'The primary value is outside the allowed range.',
  changed: 'A source rule changed. Review the new rule before saving.',
  skew: 'The readings are too far apart in time.',
  period: 'The service periods differ.',
  tolerance: 'The difference exceeds the tolerance.',
} as const satisfies Record<string, Message>
function Copy({ text, what }: { text: string; what: string }) {
  const [done, set] = useState(false)
  return (
    <button
      className="flat"
      title={t('Copy') + ' · ' + what}
      aria-label={t('Copy') + ' · ' + what}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set(true)
          setTimeout(() => set(false), 1800)
        } catch {
          window.prompt(t('Copy') + ' · ' + what, text)
        }
      }}
    >
      {done ? <Check /> : <CopyGlyph size={16} />}
      <span className="studio-sr" role="status">
        {done ? t('Copied') + ' · ' + what : ''}
      </span>
    </button>
  )
}
function AddressLine({ title, address }: { title: string; address: string }) {
  return (
    <div className="studio-address">
      <span>{title}</span>
      <code title={address}>{short(address)}</code>
      <Copy what={title} text={address} />
    </div>
  )
}
function SourceRow({ item, remove }: { item: Source; remove?: () => void }) {
  const a = description(item)
  return (
    <div className="studio-source">
      <div>
        <b title={a.title}>
          #{item.id} · {exchange(a.host) ?? label(a.title)}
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
        <button className="flat" onClick={remove} aria-label={t('Remove source') + ' #' + item.id}>
          <Trash2 />
        </button>
      )}
    </div>
  )
}
// Keep edits in this tab's memory only. On return, fetch fresh observations and
// compare the saved revision before allowing a write. Never cache a signed vote.
type Edits = { account: string; draft: Draft; tab: Tab; revision?: number; versions: number[] }
type PolicyCheck = { time: number; value: string; reason: Message | ReadingIssue[]; seq: string }
const edits = new Map<string, Edits>()
function initialPolicy(address: string) {
  const last = Array.from(edits.keys())
    .reverse()
    .find((key) => edits.get(key)?.account === address)
  const chosen = target(
    location.hash === '#studio' && last ? studioHash(last, address) : location.hash,
  )
  return { ...chosen, owner: chosen.owner || address }
}
type Props = { feeds: Feed[]; now: number; create: () => void }
export function Studio({ feeds, now, create }: Props) {
  const [address, setAddress] = useState(acct)
  const [active, setActive] = useState(() => initialPolicy(address))
  const [resume, setResume] = useState(() =>
    active.owner === address && edits.get(active.id)?.account === address
      ? edits.get(active.id)
      : undefined,
  )
  const [directory, setDirectory] = useState<Listed[]>([])
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [revision, reload] = useState(0)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState(false)
  const [receipt, setReceipt] = useState('')
  const [dirty, setDirty] = useState(Boolean(resume))
  const [tab, section] = useState<Tab>(resume?.tab ?? 'Overview')
  const [checking, setChecking] = useState(false)
  const [every, setEvery] = useState(0)
  const [observed, setObserved] = useState<PolicyCheck[]>([])
  const { id, owner } = active
  function refresh() {
    if (dirty) setResume(edits.get(id) ?? resume)
    setError(false)
    setSnapshot(undefined)
    reload((n) => n + 1)
  }
  function change(
    nextId: string,
    nextOwner: string,
    tx = '',
    nextTab: Tab = 'Overview',
    copy?: Snapshot,
  ) {
    if (dirty && (!tx || tx === receipt) && !window.confirm(t('Discard unsaved policy changes?')))
      return
    if (
      copy &&
      edits.get(nextId)?.account === address &&
      !window.confirm(t('Discard unsaved policy changes?'))
    )
      return
    if (dirty) edits.delete(id)
    if (copy)
      edits.set(nextId, {
        account: address,
        draft: draftOf(copy),
        versions: copy.sources.map((x) => x.feed.version),
        tab: 'Sources',
      })
    const next =
      nextOwner === address && edits.get(nextId)?.account === address
        ? edits.get(nextId)
        : undefined
    setResume(next)
    history.replaceState(null, '', studioHash(nextId, nextOwner))
    if (nextId !== id || nextOwner !== owner) setObserved([])
    setActive({ id: nextId, owner: nextOwner })
    setSnapshot(undefined)
    setError(false)
    setReceipt(tx)
    setDirty(Boolean(next))
    section(next?.tab ?? nextTab)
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
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    let current = true
    void loadStudio(id, owner)
      .then(async (s) => {
        if (!current) return
        const references = resume
          ? await Promise.all(
              resume.draft.references.map(
                (key) => s.sources.find((src) => src.id === key) ?? loadSource(key),
              ),
            )
          : undefined
        if (current) {
          const policy = s.config?.policy
          const problem = policy
            ? obstruction(policy, s.sources, Math.floor(s.checked / 1000))
            : undefined
          const reason: Message = problem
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
                reason:
                  policy && problem === 'unavailable'
                    ? readingIssues(policy, s.sources, Math.floor(s.checked / 1000))
                    : reason,
                seq: String(s.sources[0].feed.seq),
              },
              ...list,
            ].slice(0, 16),
          )
          setSnapshot(references ? { ...s, sources: [s.sources[0], ...references] } : s)
        }
      })
      .catch(() => {
        if (current) setError(true)
      })
    return () => {
      current = false
    }
  }, [id, owner, revision, resume])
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
        <StudioPicker
          key={getLanguage()}
          feeds={feeds}
          directory={directory}
          id={id}
          pending={pending}
          open={(key) => change(key, address)}
        />
        <button
          className="studio-refresh"
          title={t(dirty ? 'Refresh readings and keep this draft' : 'Refresh')}
          disabled={pending}
          onClick={refresh}
        >
          <RefreshCw />
          <span>{t('Refresh')}</span>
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
          <button onClick={refresh}>{t(dirty ? 'Retry loading the draft' : 'Retry')}</button>
          {dirty && <button onClick={() => change(id, owner)}>{t('Discard changes')}</button>}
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
          resume={resume}
          mine={(copy) => change(id, address, '', 'Sources', copy ? snapshot : undefined)}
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
  observed: PolicyCheck[]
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
  resume?: Edits
  mine: (copy?: boolean) => void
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
  resume,
  mine,
  saved,
  reset,
}: EditorProps) {
  const [draft, setDraft] = useState(() => resume?.draft ?? draftOf(s))
  const [sources, setSources] = useState(s.sources)
  const [ref, setRef] = useState('')
  const [refError, setRefError] = useState<Message | { other: string }>()
  const [visited, setVisited] = useState<number[]>([])
  function chooseReference(key: string) {
    setRef(key)
    setRefError(undefined)
  }
  const [error, fail] = useState<Message>()
  const [attested, setAttested] = useState('')
  const [first] = sources
  const { config, history } = s
  const before = config?.revision ?? 0
  const [removed, setRemoved] = useState<Pick<Draft, 'publishers' | 'threshold'>>()
  const conflict = Boolean(
    resume &&
    ((resume.revision !== undefined && resume.revision !== before) ||
      resume.versions.some((v, i) => v !== s.sources[i]?.feed.version)),
  )
  useEffect(() => {
    if (!dirty || readonly || conflict) return
    edits.delete(id)
    edits.set(id, {
      account: address,
      draft,
      revision: before,
      versions: sources.map((x) => x.feed.version),
      tab,
    })
  }, [dirty, readonly, conflict, id, address, draft, before, sources, tab])
  const fields = invalidFields(draft, first.feed.rule.decimals)
  const p = buildPolicy(draft, sources)
  const policy = typeof p === 'string' || dirty || !config ? p : config.policy
  const seconds = Math.floor(Math.max(now, s.checked) / 1000)
  const problem = typeof policy === 'string' ? policy : obstruction(policy, sources, seconds)
  const votes = dirty ? [] : currentVotes(s)
  const threshold = draft.threshold
  const count = threshold ? votes.length + ' / ' + draft.publishers.length : t('Off')
  const primaryAsset = priceAsset(first)
  const mismatch = sources
    .slice(1)
    .find((source) => primaryAsset && priceAsset(source) && primaryAsset !== priceAsset(source))
  const mismatched = Boolean(mismatch)
  const details =
    !conflict && !mismatched && problem === 'unavailable' && typeof policy !== 'string'
      ? readingIssues(policy, sources, seconds)
      : []
  const accepted =
    !problem && !dirty && !mismatched && s.accepted && s.accepted.seq === first.reading?.seq
  const invalid = typeof p === 'string'
  const preview = dirty || !config
  const limits = first.feed.rule
  const options = useMemo(
    () => directory.filter((row) => !referenceIssue(sources, row)),
    [directory, sources],
  )
  const canVote = Boolean(
    !dirty &&
    config &&
    address &&
    draft.publishers.includes(address) &&
    !votes.includes(address) &&
    votes.length < threshold &&
    !problem &&
    !mismatched,
  )
  const locked = readonly || pending || conflict
  function edit(patch: Partial<Draft>) {
    if (locked) return
    fail(undefined)
    setDraft({ ...draft, ...patch })
    dirtyChange(true)
  }
  function references(next: Source[]) {
    setSources(next)
    chooseReference('')
    // Comparison inputs disappear with the last reference. Never keep an
    // invalid hidden field that the user can no longer reach.
    edit({
      references: next.slice(1).map((r) => r.id),
      ...(next.length === 1
        ? { tolerance: '0', skew: fields.age ? '0' : String(Math.min(3600, Number(draft.age))) }
        : {}),
    })
  }
  async function add() {
    if (locked || !validId(ref)) return
    setPending(true)
    fail(undefined)
    try {
      const next = await loadSource(ref)
      const rejection = referenceIssue(sources, next)
      if (rejection === 'asset') setRefError({ other: priceAsset(next)! })
      else if (rejection) setRefError(issue[rejection])
      else references([...sources, next])
    } catch {
      setRefError('Could not read this oracle. Check its ID or retry.')
    } finally {
      setPending(false)
    }
  }
  async function submit(vote: boolean) {
    if (typeof p === 'string' || pending || conflict || mismatched) return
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
  const errors = {
    precision: t('Use a number with up to {n} decimal places.', { n: limits.decimals }),
    order: t('Minimum cannot exceed maximum.'),
    negative: t('The difference must be zero or greater.'),
    age: t('Enter a positive whole number of seconds.'),
    skew: t('Use whole seconds from zero to the maximum age.'),
  }
  // A shortcut can change sections and unmount its own button. Focus the new
  // field after React commits that change, falling back to the section title.
  function navigate(next: Tab, fieldId?: string) {
    flushSync(() => section(next))
    const input = fieldId ? document.getElementById(fieldId) : null
    const destination =
      input && !input.matches(':disabled') ? input : document.getElementById('studio-section-title')
    destination?.focus({ preventScroll: true })
    destination?.scrollIntoView({ block: 'center' })
  }
  const invalidPublisher = draft.publishers.findIndex(
    (a, i) => !isAccount(a) || draft.publishers.indexOf(a) !== i,
  )
  const missingPublisher =
    invalidPublisher >= 0 &&
    !draft.publishers[invalidPublisher] &&
    !visited.includes(invalidPublisher)
  function fieldIssue() {
    if (conflict || mismatch || !invalid) return
    for (const name of Object.keys(fieldInfo) as NumericField[]) {
      const code = fields[name]
      if (!code) continue
      const [target, title] = fieldInfo[name]
      const where = name === 'skew' && tab === 'Sources' ? 'Sources' : target
      return { tab: where, id: 'studio-' + name, title: t(title), detail: errors[code] }
    }
    if (p === 'votes' && invalidPublisher >= 0)
      return {
        tab: 'Consensus' as const,
        id: 'studio-publisher-' + invalidPublisher,
        title: t('Publisher') + ' ' + (invalidPublisher + 1),
        detail: t('Enter a different public Stellar address starting with G for each publisher.'),
      }
  }
  const correction = fieldIssue()
  const errorTab = p === 'votes' && missingPublisher ? undefined : correction?.tab
  const fixLink = correction && !readonly && (
    <button
      type="button"
      className="flat studio-fix"
      disabled={pending}
      onClick={() => navigate(correction.tab, correction.id)}
    >
      {t('Review {field} in {tab}', { field: correction.title, tab: t(correction.tab) })}
      <ArrowRight />
    </button>
  )
  function feedback(): [Message, string] {
    if (conflict)
      return [
        'Rules changed',
        t('The saved rules changed. Discard the draft and review the new version.'),
      ]
    if (mismatch)
      return [
        'Different assets',
        t('Compare the same asset. Remove #{id} ({other}) or choose another {asset} source.', {
          id: mismatch.id,
          other: priceAsset(mismatch)!,
          asset: primaryAsset!,
        }),
      ]
    if (correction)
      return [
        correction.tab === 'Consensus' && missingPublisher
          ? 'Finish adding publishers'
          : 'Check your rules',
        correction.detail,
      ]
    if (typeof p === 'string') return ['Check your rules', t(issue[p])]
    if (problem)
      return [preview ? 'Reading would be rejected' : 'Reading rejected', t(issue[problem])]
    if (preview)
      return [
        threshold ? 'Votes required' : 'Within limits',
        t('Preview only. Save a policy to check it on Stellar.'),
      ]
    if (accepted)
      return [
        'Reading accepted',
        sample && before === 2
          ? t('Coinbase and Bitstamp are within the allowed difference.')
          : t('Soroban returned the reading for this version.'),
      ]
    return [
      votes.length < threshold ? 'Awaiting votes' : 'Refresh needed',
      t('Only an approved reading is available to consumers.'),
    ]
  }
  const [status, reason] = feedback()
  const field = (name: NumericField) => {
    const title = fieldInfo[name][1]
    const code = fields[name]
    const time = name === 'age' || name === 'skew'
    const value = draft[name]
    const hintId = 'studio-' + name + '-hint'
    const hint = code ? errors[code] : time ? duration(value) : ''
    return (
      <label>
        <span>
          {t(title)}
          {!time && unit(first) ? ' (' + unit(first) + ')' : ''}
        </span>
        <input
          id={'studio-' + name}
          inputMode={time ? 'numeric' : 'decimal'}
          disabled={locked}
          maxLength={60}
          aria-invalid={!!code}
          aria-describedby={hint ? hintId : undefined}
          value={time ? value : localized(value)}
          onChange={(e) => edit({ [name]: e.target.value })}
        />
        {hint && (
          <small id={hintId} className={code ? 'studio-bad' : ''}>
            {hint}
          </small>
        )}
      </label>
    )
  }
  const publicKey = (i: number, v: string) =>
    edit({ publishers: draft.publishers.map((a, n) => (i === n ? v.trim() : a)) })
  function members(next: string[]) {
    setVisited([])
    setRemoved(next.length ? undefined : { publishers: draft.publishers, threshold })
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
            data-error={errorTab === name || undefined}
            aria-invalid={errorTab === name || undefined}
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
        <section className="studio-ticket" aria-label={t('Policy check')}>
          <div className="studio-status">
            <FileCheck2 />
            {t('Policy check')}
            {readonly && <b>{t('Read only')}</b>}
          </div>
          <div role="status" aria-atomic="true">
            <strong
              className={
                'studio-verdict ' +
                ((problem || conflict || mismatched) && !(p === 'votes' && missingPublisher)
                  ? 'studio-bad'
                  : accepted
                    ? 'studio-ok'
                    : '')
              }
            >
              {accepted ? (
                <CircleCheck />
              ) : (problem || conflict || mismatched) && !(p === 'votes' && missingPublisher) ? (
                <CircleAlert />
              ) : null}
              {t(status)}
            </strong>
            {!mismatched && !details.length && (
              <Comparison sources={sources} limit={draft.tolerance} />
            )}
            <p className={details.length ? 'studio-sr' : undefined}>{reason}</p>
          </div>
          {!!details.length && (
            <>
              <ReadingDetails issues={details} />
              {details.some((item) => item.kind === 'expired' && !item.registry) && !readonly && (
                <button
                  className="flat studio-fix"
                  disabled={pending}
                  onClick={() => navigate('Rules', 'studio-age')}
                >
                  {t('Review {field} in {tab}', { field: t('Maximum age'), tab: t('Rules') })}
                  <ArrowRight />
                </button>
              )}
            </>
          )}
          {fixLink}
          {threshold > 0 && (
            <div className="studio-stat">
              <span>{t('Publisher votes')}</span>
              <b>
                {count} · {t('Required votes')} {threshold}
              </b>
            </div>
          )}
          {readonly && (
            <>
              {sample && config && (
                <button className="primary wide" disabled={pending} onClick={() => mine(true)}>
                  {t('Copy example to draft')} <ArrowRight />
                </button>
              )}
              <button
                className={sample && config ? 'flat wide' : 'primary wide'}
                disabled={pending}
                onClick={() => mine()}
              >
                {t(
                  sample && !address && !edits.has(id)
                    ? 'Start with the primary source'
                    : 'Open my policy',
                )}{' '}
                <ArrowRight />
              </button>
            </>
          )}
          <small>
            {t('Last check')} · {stamp(s.checked)}
          </small>
        </section>
        <section className="studio-sheet">
          <div className="studio-intro">
            <div>
              <span className="small-title">
                {sample ? t('Testnet example') : readonly ? t('Public policy') : t('My policy')}
                {before ? ' · v' + before : ''}
                {!readonly && ' · ' + t(dirty ? 'Draft' : before ? 'Saved' : 'Not saved')}
              </span>
              <h2 id="studio-section-title" tabIndex={-1}>
                {tab === 'Overview'
                  ? primaryAsset
                    ? primaryAsset + ' / ' + unit(first)
                    : label(description(first).title)
                  : t(tab)}
              </h2>
            </div>
            <span className="studio-level">
              {sources.length === 1 ? t('One source') : t('{n} sources', { n: sources.length })}
            </span>
          </div>
          {tab === 'Overview' && (
            <>
              <div className="studio-reading">
                <strong>{rendered(first)}</strong>
                <div>
                  {exchange(description(first).host) ||
                    description(first).host ||
                    t('Primary reading')}{' '}
                  · #{id}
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
              <button className="studio-next" onClick={() => navigate('Consensus')}>
                <Users />
                {t('Publisher votes')}
                <b>{count}</b>
                <ChevronRight />
              </button>
              <button className="studio-next" onClick={() => navigate('Rules', 'studio-age')}>
                <Clock3 />
                {t('Maximum age')}
                <b>{duration(draft.age)}</b>
                <ChevronRight />
              </button>
              {config && owner && !dirty && (
                <div className="studio-call">
                  <span>{t('Read from the Studio contract')}</span>
                  <code>
                    get_latest({owner}, {id}, {config.revision})
                  </code>
                  <Copy
                    what={t('Read from the Studio contract')}
                    text={'get_latest(' + owner + ', ' + id + ', ' + config.revision + ')'}
                  />
                </div>
              )}
            </>
          )}
          {tab === 'Sources' && (
            <>
              <p>
                {readonly
                  ? t(
                      'Each reference is compared with the primary reading. Both must cover the same period.',
                    )
                  : t(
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
              {mismatched && (
                <p role="alert" className="studio-bad">
                  {reason}
                </p>
              )}
              {sources.length > 1 && (
                <>
                  <div className="studio-fields">
                    {field('tolerance')}
                    {field('skew')}
                  </div>
                  {!mismatched && (
                    <div className="studio-field-result">
                      <Comparison sources={sources} limit={draft.tolerance} />
                      <TimeGap sources={sources} limit={fields.skew ? undefined : draft.skew} />
                      {problem === 'tolerance' && (
                        <p className="studio-bad">{t(issue.tolerance)}</p>
                      )}
                    </div>
                  )}
                </>
              )}
              {!readonly && !conflict && sources.length < 3 && (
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
                        onChange={(e) => chooseReference(e.target.value)}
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
                        aria-invalid={!!refError}
                        aria-describedby={refError ? 'studio-reference-error' : undefined}
                        onChange={(e) => chooseReference(e.target.value.replace(/^#/, ''))}
                      />
                    </label>
                    <button onClick={add} disabled={pending || !validId(ref)}>
                      <Plus />
                      {t('Add source')}
                    </button>
                  </div>
                  {refError && (
                    <p role="alert" className="studio-bad" id="studio-reference-error">
                      {typeof refError === 'string'
                        ? t(refError)
                        : t('Oracle #{id} tracks {other}. Choose a source for {asset}.', {
                            id: ref,
                            other: refError.other,
                            asset: primaryAsset!,
                          })}
                    </p>
                  )}
                  <button className="flat" disabled={pending || dirty} onClick={create}>
                    {t('Create oracle')} <ArrowUpRight />
                  </button>
                  {dirty && (
                    <small>{t('Save or discard the draft to create another oracle.')}</small>
                  )}
                </div>
              )}
            </>
          )}
          {tab === 'Consensus' && (
            <>
              {!threshold && (
                <div className="studio-explain">
                  <p>{t('This policy does not require votes.')}</p>
                  {sample && before === 2 && (
                    <>
                      <p>
                        {t(
                          'Version 2 compares Coinbase and Bitstamp. The two votes were for version 1, using test accounts run by one operator.',
                        )}
                      </p>
                      <button className="flat" onClick={() => navigate('History')}>
                        {t('View earlier votes')} <ArrowRight />
                      </button>
                    </>
                  )}
                </div>
              )}
              {removed && (
                <button
                  className="flat"
                  disabled={locked}
                  onClick={() => {
                    edit(removed)
                    setRemoved(undefined)
                  }}
                >
                  <Undo2 />
                  {t('Restore publishers')}
                </button>
              )}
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
                      id={'studio-publisher-' + i}
                      onBlur={() => setVisited((list) => (list.includes(i) ? list : [...list, i]))}
                      aria-invalid={
                        visited.includes(i) && (!isAccount(a) || draft.publishers.indexOf(a) !== i)
                      }
                      aria-describedby={p === 'votes' ? 'studio-voter-error' : undefined}
                      value={a}
                      maxLength={56}
                      onChange={(e) => publicKey(i, e.target.value)}
                    />
                  </label>
                  {readonly ? (
                    <Copy what={t('Publisher') + ' ' + (i + 1)} text={a} />
                  ) : (
                    draft.publishers.length > 2 && (
                      <button
                        className="flat"
                        disabled={locked}
                        aria-label={t('Remove publisher') + ' ' + (i + 1)}
                        onClick={() => members(draft.publishers.filter((_, n) => n !== i))}
                      >
                        <Trash2 />
                      </button>
                    )
                  )}
                </div>
              ))}
              {p === 'votes' && (
                <p
                  id="studio-voter-error"
                  className={visited.includes(invalidPublisher) ? 'studio-bad' : ''}
                >
                  {t(issue.votes)}
                </p>
              )}
              {!readonly && draft.publishers.length === 2 && (
                <button className="flat wide" disabled={locked} onClick={() => members([])}>
                  {t('Disable consensus and remove both publishers')}
                </button>
              )}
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
                {readonly
                  ? t('These limits apply to the primary reading. Registry expiry still applies.')
                  : t(
                      'Set the range and expiry your contract accepts. These limits cannot extend registry freshness.',
                    )}
              </p>
              {!config && !dirty && (
                <small>
                  {t('The starting limits come from the registry. Narrow them for your use case.')}
                </small>
              )}
              <div className="studio-fields">
                {field('minimum')}
                {field('maximum')}
                {field('age')}
                {sources.length > 1 && field('skew')}
              </div>
              <p>
                {t('Registry age limit')} · {duration(String(limits.max_age))}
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
              {sample && before === 2 && (
                <p>
                  {t(
                    'Version 2 compares Coinbase and Bitstamp. The two votes were for version 1, using test accounts run by one operator.',
                  )}
                </p>
              )}
              <h3>{t('Checks in this tab')}</h3>
              {observed.map((item) => (
                <div key={item.time} className="studio-entry">
                  <div>
                    <b>{item.value}</b> · {t('Sequence')} {item.seq}
                    <small>{stamp(item.time)}</small>
                  </div>
                  {typeof item.reason === 'string' ? (
                    <span>{t(item.reason)}</span>
                  ) : (
                    <div>
                      <ReadingDetails issues={item.reason} />
                    </div>
                  )}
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
          <div className="studio-controls">
            {owner && <AddressLine title={t('Policy owner')} address={owner} />}
            {owner && config && !dirty && (
              <div className="studio-address">
                <span>{t('Share policy link')}</span>
                <Copy
                  what={t('Share policy link')}
                  text={location.origin + location.pathname + studioHash(id, owner)}
                />
              </div>
            )}
            {!readonly && (
              <>
                <p>
                  {t(
                    'This policy belongs to your browser test account. The source oracle and existing payments stay unchanged.',
                  )}
                </p>
                {correction
                  ? fixLink
                  : (conflict || invalid || mismatched || (problem && preview)) && (
                      <p className="studio-note">
                        {conflict || invalid || mismatched
                          ? reason
                          : t(
                              'The current reading would be rejected. You can still save this policy.',
                            )}
                      </p>
                    )}
                {dirty && !correction && !problem && !conflict && !mismatch && (
                  <b className="studio-save-summary">{t(status)}</b>
                )}
                {dirty && config && (
                  <small>{t('This draft will replace your saved rules only when you sign.')}</small>
                )}
                {dirty && config && config.policy.threshold > 0 && (
                  <p className="studio-note">
                    {t('Saving a new version clears all current votes.')}
                  </p>
                )}
                <button
                  className="primary wide"
                  disabled={
                    pending ||
                    conflict ||
                    mismatched ||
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
