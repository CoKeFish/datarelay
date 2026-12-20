import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronRight, Clock3, Copy, Layers3, RefreshCw, Search } from 'lucide-react'
import {
  checkedEvery,
  collapse,
  describeListed,
  inOrder,
  isFresh,
  type Directory as List,
  type Listed,
  type Row,
} from '../directory'
import bridge from '../../contracts/deployments/bridge.json'
import { fromServer, serviceInfo } from '../engine'
import { contractUrl, relative, stamp } from '../format'
import { getLanguage, label, numberText, t } from '../i18n'
import { heartbeatSeconds } from '../rule'
import { intervalName, type Key } from '../sources'
import { Mark, ModalBox } from './ui'
import { Upkeep } from './Upkeep'

const short = (address: string) => address.slice(0, 4) + '…' + address.slice(-4)
/** A contract of a few lines that reads one oracle and refuses what it should not trust. */
const readerExample = 'https://github.com/CoKeFish/datarelay/blob/main/contracts/reader/src/lib.rs'
/** Units are stored as contract symbols. Show them the way people write them. */
const written: Record<string, string> = {
  unitless: '',
  percent: '%',
  celsius: '°C',
  usd_gal: 'USD/gal',
}
const unitText = (unit: string) => written[unit] ?? unit
const account = (address: string) =>
  contractUrl(address).replace('/contract/', address.startsWith('C') ? '/contract/' : '/account/')

/** Seconds after which a list counts as old. A changed value can already have been published. */
const tooOld = 120
/** The last list this page got. Coming back to it shows something at once. */
let remembered: List | undefined
/**
 * The server answers with the list it has and renews it behind the answer, so the first
 * visitor after a quiet hour gets an old one. Show it, and ask again a moment later.
 * An answer is kept for half a minute on its way here, so the next request names the list
 * it already has: that makes it another address, which nobody kept.
 */
async function latest(show: (list: List) => void, has?: number, tries = 2): Promise<void> {
  const again = has ? `?after=${has}&try=${tries}` : ''
  // Gathering the registry for the first visitor takes a few seconds.
  const found = await fromServer<List>('directory' + again, 60000)
  remembered = found
  show(found)
  if (!tries || Date.now() / 1000 - found.updated <= tooOld) return
  await new Promise((done) => setTimeout(done, 6000))
  return latest(show, found.updated, tries - 1)
}

function state(item: Listed, now: number) {
  if (item.paused) return 'Paused'
  if (item.at === undefined) return 'No reading yet'
  return isFresh(item, now / 1000) ? 'Active' : 'Expired'
}

/** A line of code or a command, with a button to copy it. */
function Snippet({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="snippet">
      <code>{text}</code>
      <button
        type="button"
        aria-label={t('Copy')}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }
      >
        <Copy size={15} />
        {copied ? t('Copied') : t('Copy')}
      </button>
    </div>
  )
}

function Detail({
  studio,
  row: { item, copies },
  registry,
  service,
  deposits,
  now,
  close,
}: {
  row: Row
  studio: (id: string) => void
  registry: string
  service?: string
  /** Whether this server takes deposits that pay for updates. */
  deposits: boolean
  now: number
  close: () => void
}) {
  const about = describeListed(item, getLanguage())
  const others = copies.slice(0, 6).map((copy) => '#' + copy.id)
  if (copies.length > others.length) others.push('+' + (copies.length - others.length))
  const call = item.group ? `get_group_latest(${item.group.id})` : `get_latest(${item.id})`
  const flag = item.group ? `get_group_latest --id ${item.group.id}` : `get_latest --id ${item.id}`
  // The tool asks for an account even to read. Reading signs nothing, so any existing one serves.
  const unit = unitText(item.unit)
  return (
    <ModalBox title={'#' + item.id + ' · ' + label(about.title)} close={close}>
      <div className="metric between">
        <div>
          <div className="small-title">{about.host}</div>
          <span className="val json-value">
            {item.value === undefined ? '—' : numberText(item.value)}
            {unit && <small>{unit}</small>}
          </span>
        </div>
        <span className={'status ' + (state(item, now) === 'Active' ? 'Active' : 'Pending')}>
          <i />
          {label(state(item, now))}
        </span>
      </div>
      <button className="wide flat" onClick={() => studio(String(item.id))}>
        Oracle Studio <ChevronRight />
      </button>
      <dl className="facts">
        {about.url && (
          <>
            <dt>{t('Source page')}</dt>
            <dd>
              <a className="source-link" href={about.url} target="_blank" rel="noreferrer">
                {about.host} <ArrowUpRight size={14} />
              </a>
              {about.browser && <small> · {t('Opened in a browser')}</small>}
            </dd>
          </>
        )}
        {about.position && about.position !== about.title && (
          <>
            <dt>{t('Position on the page')}</dt>
            <dd>
              <code>{about.position}</code>
            </dd>
          </>
        )}
        <dt>{t('Updated')}</dt>
        <dd>
          {item.at === undefined ? '—' : stamp(item.at * 1000)} ·{' '}
          {t('{n} readings', { n: item.seq })}
          {item.publisher === service && (
            <small>
              <br />
              {t('Checks every {check} · Confirms every {time} if unchanged', {
                check: intervalName(checkedEvery(item) / 60),
                time: intervalName(heartbeatSeconds(item.maxAge) / 60),
              })}
            </small>
          )}
        </dd>
        <dt>{t('Owner')}</dt>
        <dd>
          <a className="source-link" href={account(item.owner)} target="_blank" rel="noreferrer">
            {item.owner === service ? 'DataRelay' : short(item.owner)} <ArrowUpRight size={14} />
          </a>
          {item.publisher === service && <small> · {t('Kept updated by DataRelay')}</small>}
        </dd>
        {item.group && (
          <>
            <dt>{t('Group #{id}', { id: item.group.id })}</dt>
            <dd>{item.group.name.replaceAll('_', ' ')}</dd>
          </>
        )}
        {copies.length > 0 && (
          <>
            <dt>{t('Same data')}</dt>
            <dd>
              {t('{n} more oracles read this number', { n: copies.length })}: {others.join(', ')}
            </dd>
          </>
        )}
      </dl>
      <h3>{t('Read it from a contract')}</h3>
      <p className="hint">{t('Returns the current reading, or nothing once it expires.')}</p>
      <Snippet text={`registry.${call}`} />
      <Snippet
        text={`stellar contract invoke --id ${registry} --network testnet --source-account ${service ?? bridge.owner} -- ${flag}`}
      />
      <p className="links">
        <a className="source-link" href={contractUrl(registry)} target="_blank" rel="noreferrer">
          {t('Registry')} {short(registry)} <ArrowUpRight size={14} />
        </a>
        <a className="source-link" href={readerExample} target="_blank" rel="noreferrer">
          {t('A minimal contract that reads an oracle')} <ArrowUpRight size={14} />
        </a>
      </p>
      {deposits && item.publisher === service && !item.paused && (
        <Upkeep feed={item.id} every={checkedEvery(item)} />
      )}
    </ModalBox>
  )
}

/** Every oracle of the registry, for anyone: no account and no key. */
export function Directory({
  now,
  wallet,
  studio,
}: {
  now: number
  wallet?: string
  studio: (id: string) => void
}) {
  const [list, setList] = useState(remembered)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [onlyMine, setOnlyMine] = useState(false)
  const [open, setOpen] = useState<Row>()
  const [service, setService] = useState<string>()
  const [deposits, setDeposits] = useState(false)

  const failed = () => setError(t('Could not load the directory.'))
  function load() {
    setLoading(true)
    setError('')
    void latest(setList)
      .catch(failed)
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    void latest(setList)
      .catch(failed)
      .finally(() => setLoading(false))
    void serviceInfo().then((info) => {
      setService(info.address ?? undefined)
      setDeposits(Boolean(info.deposits))
    })
  }, [])

  const feeds = list?.feeds ?? []
  const at = now / 1000
  const words = query.trim().toLowerCase()
  const mineOnly = Boolean(wallet) && onlyMine
  // What a visitor sees first: each piece of data once, and only readings in force.
  const usual = collapse(
    feeds.filter((item) => isFresh(item, at)),
    at,
    service,
  )
  const found = feeds.filter((item) => {
    if (mineOnly && item.owner !== wallet) return false
    if (!all && !words && !mineOnly && !isFresh(item, at)) return false
    const about = describeListed(item, getLanguage())
    return [
      item.id,
      about.title,
      about.position,
      about.host,
      item.unit,
      item.owner,
      item.group?.name,
    ]
      .join(' ')
      .toLowerCase()
      .includes(words)
  })
  const shown = inOrder(
    all ? found.map((item) => ({ item, copies: [] })) : collapse(found, at, service),
    at,
  )
  return (
    <>
      <div className="toolbar">
        <h2>
          {t('Public oracles')} <span className="count">{shown.length}</span>
        </h2>
        <div className="tools">
          <div className="input-wrap">
            <Search />
            <input
              type="search"
              placeholder={t('Search by site, number or owner...')}
              aria-label={t('Search oracles')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {wallet && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={onlyMine}
                onChange={(e) => setOnlyMine(e.target.checked)}
              />
              {t('Only mine')}
            </label>
          )}
          <label className="check-label">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            {t('Show expired and repeated too ({n})', { n: feeds.length - usual.length })}
          </label>
          <button type="button" className="flat" disabled={loading} onClick={load}>
            <RefreshCw size={15} className={loading ? 'spin' : undefined} />
            {t('Refresh')}
          </button>
        </div>
      </div>
      <div className="table directory">
        {shown.length > 0 && (
          <div className="row headings">
            {['Oracle', 'Status', 'Latest value', 'Owner', 'Frequency', 'Updated', ''].map((h) => (
              <span key={h}>{label(h)}</span>
            ))}
          </div>
        )}
        {shown.map((row) => {
          const { item, copies } = row
          const about = describeListed(item, getLanguage())
          const status = state(item, now)
          const unit = unitText(item.unit)
          return (
            <button className="row" key={item.id} onClick={() => setOpen(row)}>
              <span className="identity">
                <Mark k={item.category as Key} />
                <span>
                  <strong>{label(about.title)}</strong>
                  <small>
                    #{item.id} · {about.host}
                    {item.group && ' · ' + item.group.name.replaceAll('_', ' ')}
                    {copies.length > 0 && ' · ' + t('{n} more read the same', { n: copies.length })}
                  </small>
                </span>
              </span>
              <span>
                <span className={'status ' + (status === 'Active' ? 'Active' : 'Pending')}>
                  <i />
                  {label(status)}
                </span>
              </span>
              <span className="val json-value">
                {item.value === undefined ? '—' : numberText(item.value)}
                {unit && <small>{unit}</small>}
              </span>
              <span>
                <small>
                  {item.owner === wallet
                    ? t('You')
                    : item.owner === service
                      ? 'DataRelay'
                      : short(item.owner)}
                </small>
              </span>
              <span>
                <Clock3 size={15} />
                {t('Every')} {intervalName(checkedEvery(item) / 60)}
              </span>
              <span title={item.at ? stamp(item.at * 1000) : undefined}>
                {item.at ? relative(item.at * 1000, now) : '—'}
              </span>
              <ChevronRight size={17} />
            </button>
          )
        })}
        {!shown.length && (
          <div className="empty">
            <Layers3 />
            {loading ? t('Reading the registry…') : error || t('No oracles match your search.')}
            {error && <button onClick={load}>{t('Retry')}</button>}
          </div>
        )}
      </div>
      {open && list && (
        <Detail
          row={open}
          studio={studio}
          registry={list.registry}
          service={service}
          deposits={deposits}
          now={now}
          close={() => setOpen(undefined)}
        />
      )}
    </>
  )
}
