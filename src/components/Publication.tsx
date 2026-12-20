import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, Clock3 } from 'lucide-react'
import { isPublished, isManaged, meta, offline, serviceInfo, type Feed } from '../engine'
import { contractUrl, displayName, txUrl } from '../format'
import { ConfirmedReading } from './TestnetPanel'
import { label, t } from '../i18n'
import { ModalBox, Val } from './ui'
import { Delivery } from './Delivery'
import { Upkeep } from './Upkeep'
import { host, type PublicationStages } from '../useWorkspace'
import { intervalName, isFreight } from '../sources'

type Props = {
  stages: PublicationStages
  feeds: Feed[]
  busy: string[]
  retry: (feed: Feed) => void
  open: (feed: Feed) => void
  /** Open the payment example, with this rate when it is one that pays freight. */
  pay: (feed?: Feed) => void
  close: () => void
}

function ElapsedTime() {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const clock = setInterval(
      () => setElapsed(Math.round((performance.now() - start) / 1000)),
      1000,
    )
    return () => clearInterval(clock)
  }, [])
  return (
    <span role="timer" aria-live="off" aria-label={t('Elapsed time')}>
      <Clock3 aria-hidden="true" />
      {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
    </span>
  )
}

/** What can follow a publication. Nobody has to: the oracle already works and is kept updated. */
function NextStep({ feed }: { feed: Feed }) {
  const [offered, setOffered] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!offline) void serviceInfo().then((info) => setOffered(Boolean(info.deposits)))
  }, [])
  if (!offered) return null
  return (
    <section className="next-step">
      {open ? (
        <Upkeep feed={Number(feed.chain!.id)} every={feed.interval * 60} />
      ) : (
        <>
          <div className="between">
            <strong>{t('Pay for its updates')}</strong>
            <small>{t('Optional')}</small>
          </div>
          <p className="hint">
            {t(
              'DataRelay keeps it updated either way. A deposit in test USDC covers the network fees: you approve each part after its readings are published, and take back the rest.',
            )}
          </p>
          <button type="button" className="wide" onClick={() => setOpen(true)}>
            {t('See the deposit')}
          </button>
        </>
      )}
    </section>
  )
}

/** It existed and kept its last reading: this request published nothing for it. */
const kept = (f: Feed) => Boolean(f.chain?.reused && !f.chain.renewed)

export function Publication({ feeds, busy, stages, retry, open, pay, close }: Props) {
  const running = feeds.some((f) => busy.includes(f.id))
  const pending = feeds.filter((f) => !f.chain?.reused && !isPublished(f))
  const reused = feeds.filter(kept).length
  const renewed = feeds.filter((f) => f.chain?.renewed)
  const allReused = reused > 0 && reused === feeds.length
  const active =
    pending.find((f) => stages[f.id] && busy.includes(f.id) && !f.chainError) ?? pending[0]
  const phase = !active
    ? 'complete'
    : (stages[active.id] ?? (active.chain ? 'publish' : 'register'))
  const failed = Boolean(active && !running)
  const group = feeds[0]?.group
  const batch = group && feeds.every((f) => !f.chain)
  const title = !pending.length
    ? reused
      ? t(feeds.length === 1 ? 'Existing oracle found' : 'Oracle details')
      : t('Published on Stellar Testnet')
    : running
      ? t('Publishing to Stellar Testnet…')
      : t('Publication incomplete')
  const unavailable = feeds.some((feed) => kept(feed) && feed.chain?.confirmed === null)
  const progress = {
    prepare: t('Preparing the oracle and its test account…'),
    register: t('Registering the oracle in the Stellar contract…'),
    publish: t('Sending the first reading to the contract…'),
    complete: allReused
      ? t('No new transaction was needed.')
      : reused
        ? t('Existing oracles were reused.')
        : renewed.length === 1 && feeds.length === 1
          ? t(
              'Public oracles are shared. #{id} already reads this number, and your reading is its number {n}.',
              {
                id: renewed[0].chain!.id,
                n: renewed[0].chain!.seq,
              },
            )
          : t('Reading confirmed.'),
  }[phase]
  const sharedTx =
    group && !pending.length && feeds.every((f) => f.chain?.tx === feeds[0].chain?.tx)
      ? feeds[0].chain?.tx
      : undefined
  return (
    <ModalBox title={title} close={close}>
      {!allReused && (
        <Delivery phase={phase} failed={failed} receipt={feeds.map((f) => f.chain?.tx).join(',')} />
      )}
      <div className="delivery-summary">
        <div className="delivery-status">
          <div role="status" aria-live="polite" aria-atomic="true">
            {failed ? (
              <strong>
                {phase === 'prepare'
                  ? t('Preparation interrupted.')
                  : active.chain
                    ? t('Registered · awaiting first reading')
                    : t('Registration not confirmed.')}
              </strong>
            ) : (
              <>
                <strong>
                  {active &&
                    running &&
                    feeds.length > 1 &&
                    !group &&
                    t('Oracle {n} of {total}', {
                      n: feeds.indexOf(active) + 1,
                      total: feeds.length,
                    }) + ' · '}
                  {progress}
                </strong>
                {phase === 'complete' && !unavailable && (
                  <div>
                    <Clock3 />
                    {t(
                      feeds.every(isManaged)
                        ? 'Checks every {interval}.'
                        : 'Checks every {interval} while this tab is open.',
                      { interval: intervalName(feeds[0].interval) },
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          {active && running && (
            <div>
              <ElapsedTime />
              {t('Keep this tab open.')}
            </div>
          )}
        </div>
        {group && (
          <strong>
            {group.name}
            {feeds[0].chain?.group && ' · #' + feeds[0].chain.group}
          </strong>
        )}
        {feeds.map((f) => (
          <div className="publication-item" key={f.id}>
            <div className="between">
              <strong>
                {displayName(f)}
                {f.chain && ' · #' + f.chain.id}
              </strong>
              {!kept(f) && <Val unit={meta(f).unit} k={f.key} n={f.readings[0].value} />}
            </div>
            {isPublished(f) && f.chain?.tx && !kept(f) && !sharedTx && (
              <a className="source-link" href={txUrl(f.chain.tx)} target="_blank" rel="noreferrer">
                {t('View transaction')} <ArrowUpRight size={15} />
              </a>
            )}
            {f.chain && kept(f) && (
              <div className="reused-reading">
                <ConfirmedReading feed={f} />
                <div className="between">
                  <small>{t('Web reading')}</small>
                  <Val unit={meta(f).unit} k={f.key} n={f.readings[0].value} />
                </div>
                {f.chain.tx && f.chain.confirmed && (
                  <a
                    className="source-link"
                    href={txUrl(f.chain.tx)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('View last publication')} <ArrowUpRight size={15} />
                  </a>
                )}
                <a
                  className="source-link"
                  href={contractUrl(f.chain.registry)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('View registry on Stellar')} <ArrowUpRight size={15} />
                </a>
              </div>
            )}
            {feeds.length === 1 && pending.includes(f) && (
              <a className="source-link" href={meta(f).url} target="_blank" rel="noreferrer">
                {host(f)} <ArrowUpRight size={15} />
              </a>
            )}
            {!running && isFreight(f.key) && f.chain && isPublished(f) && (
              <button className="wide primary" onClick={() => pay(f)}>
                {t('Try a payment with oracle #{id}', { id: f.chain.id })}
              </button>
            )}
            {feeds.length > 1 && pending.includes(f) && !batch && (
              <small>{f.chain ? t('Registered · awaiting first reading') : t('Pending')}</small>
            )}
            {!running && !batch && pending.includes(f) && (
              <>
                {f.chainError && <p className="notice error">{label(f.chainError)}</p>}
                <button className="wide" onClick={() => retry(f)}>
                  {t('Retry publication')}
                </button>
              </>
            )}
          </div>
        ))}
        {sharedTx && (
          <a className="source-link" href={txUrl(sharedTx)} target="_blank" rel="noreferrer">
            {t('View transaction')} <ArrowUpRight size={15} />
          </a>
        )}
        {!running && batch && (
          <>
            {feeds[0].chainError && <p className="notice error">{label(feeds[0].chainError)}</p>}
            <button className="wide" onClick={() => retry(feeds[0])}>
              {t('Retry publication')}
            </button>
          </>
        )}
      </div>
      {!running && !pending.length && feeds.length === 1 && isManaged(feeds[0]) && (
        <NextStep feed={feeds[0]} />
      )}
      {!running && !pending.length && !offline && !feeds.some((f) => isFreight(f.key)) && (
        <button className="wide" onClick={() => pay()}>
          {t('See a contract pay with an oracle')}
        </button>
      )}
      {running ? (
        <button className="wide" onClick={close}>
          {t('Minimize')}
        </button>
      ) : (
        <button
          className={
            pending.length || feeds.some((f) => isFreight(f.key) && isPublished(f))
              ? 'wide'
              : 'wide primary'
          }
          onClick={() => (feeds.length === 1 ? open(feeds[0]) : close())}
        >
          {!pending.length && <Check />}
          {feeds.length === 1 ? t('View oracle') : t('My oracles')}
        </button>
      )}
    </ModalBox>
  )
}
