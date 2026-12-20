import { t, decimalInput, label } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, FlaskConical, RefreshCw, ShieldCheck, Truck } from 'lucide-react'
import {
  event,
  offline,
  formatUnits,
  makeFeed,
  onChain,
  quote,
  rateFor,
  read,
  tokenUnits,
  readingFor,
  type Feed,
  type Quote,
} from '../engine'
import { txUrl, displayName, localizedValue as valueText, localizedUnits } from '../format'
import { reason } from '../reasons'
import { simulationResult, unusedOrder } from '../simulation'
import { isFreight, sources, type FreightKey, type Key } from '../sources'
import type { Workspace } from '../useWorkspace'
import { Evidence, Problem } from './ui'
import { SourceCheck } from './SourceCheck'
import { Refused } from '../undone'
import { transactions } from '../../contracts/deployments/payment.json'

/** The error of the contract for an order that was already paid. */
const duplicateCode = transactions.duplicate.contractError

const amountText = (units: bigint) =>
  localizedUnits(formatUnits(units)) + (offline ? ' USDC' : ' XLM')
const nextDay = (iso: string) => new Date(Date.parse(iso) + 86400000).toISOString().slice(0, 10)

type Order = { id: string; shipment: Key; date: string; amount: string }
type Payment =
  { state: 'busy' } | { state: 'refused'; text: string; unsent: boolean; duplicate: boolean }

/** Settles the same order in the deployed freight contract, with test XLM. */
function TestnetPayment({ feed, order, log }: { feed: Feed; order: Order; log: Workspace['log'] }) {
  const [payment, setPayment] = useState<Payment>()
  // Keep the original transaction visible while demonstrating a rejected retry.
  const [receipt, setReceipt] = useState<{ amount: string; hash: string }>()
  async function pay() {
    setPayment({ state: 'busy' })
    try {
      const { settleOrder, testAccount } = await import('../testnet')
      const { amount, hash } = await settleOrder(feed, order, await testAccount())
      setReceipt({ amount, hash })
      setPayment(undefined)
      log(event(feed, 'Paid on Testnet', `${order.id} · ${amount} XLM`, 'ok'))
    } catch (e) {
      const text = e instanceof Error ? e.message : t('Payment failed.')
      // Only a duplicate has a refusal of its own on the ledger to show.
      const duplicate = e instanceof Refused && e.code === duplicateCode
      setPayment({ state: 'refused', text, unsent: e instanceof Refused, duplicate })
      log(event(feed, 'Testnet refused payment', `${order.id} · ${text}`, 'warn'))
    }
  }
  const busy = payment?.state === 'busy'
  return (
    <>
      <button
        className="primary wide"
        disabled={busy || !order.id || !order.date || !tokenUnits(order.amount)}
        onClick={pay}
      >
        {busy ? <RefreshCw className="spin" /> : <ShieldCheck />}
        {busy
          ? t('Waiting for Testnet…')
          : receipt
            ? t('Test duplicate payment')
            : t('Pay on Testnet with test XLM')}
      </button>
      {payment?.state === 'refused' && (
        <div className="notice error" role="alert">
          {t('Contract:')} {label(payment.text)}
          {payment.unsent && (
            <p>
              {t(
                'It refused the order in a simulation, before anything was sent. This attempt has no transaction and paid nothing.',
              )}
              {payment.duplicate && (
                <>
                  {' '}
                  <a href={txUrl(transactions.duplicate.hash)} target="_blank" rel="noreferrer">
                    {t('See a duplicate payment refused on Stellar')} <ArrowUpRight size={13} />
                  </a>
                </>
              )}
            </p>
          )}
        </div>
      )}
      {receipt && (
        <div className="notice" role="status">
          {t('Paid')} {localizedUnits(receipt.amount)} {t('test XLM.')}{' '}
          {feed.chain && (
            <span>
              #{feed.chain.id} · {order.id} ·{' '}
            </span>
          )}
          <a href={txUrl(receipt.hash)} target="_blank" rel="noreferrer">
            {t('View transaction')} <ArrowUpRight size={13} />
          </a>
        </div>
      )}
    </>
  )
}

type Props = {
  workspace: Workspace
  now: number
  id: string
  openCreate: () => void
  viewProof: () => void
}
function Orders({ workspace, now, id, openCreate, viewProof }: Props) {
  const { data, log, recordPaid } = workspace
  const list = data.feeds.filter(
    (f): f is Feed & { key: FreightKey } => isFreight(f.key) && (offline || onChain(f)),
  )
  const [selected, setSelected] = useState(id)
  const feed = list.find((f) => f.id === selected) ?? list[0]
  const [shipment, setShipment] = useState<Key>(feed?.key ?? 'container')
  const [date, setDate] = useState(
    feed?.chain?.confirmed?.start ?? feed?.readings[0].start ?? '2026-12-16',
  )
  const [amount, setAmount] = useState('1000')
  const [order, setOrder] = useState(() =>
    offline ? unusedOrder(data.paid) : 'DR-' + crypto.randomUUID().slice(0, 8),
  )
  const [attempt, setAttempt] = useState<Quote>()
  if (!feed)
    return (
      <div className="empty">
        <Truck />
        {offline
          ? t('Create a freight oracle to simulate a payment.')
          : t('Publish a freight rate to pay your first order.')}
        <button className="primary" onClick={openCreate}>
          {t('Create oracle')}
        </button>
      </div>
    )
  const latest = feed.chain?.confirmed ?? feed.readings[0]
  const r = rateFor(feed, date)
  const orderId = order.trim()
  const paid = offline && data.paid.includes(orderId)
  // A reading can be newer than the last tick of the clock.
  const base = decimalInput(amount)
  const current = quote(feed, shipment, date, base, paid, Math.max(now, feed.readings[0].time))
  const result = offline
    ? simulationResult(orderId, current, attempt)
    : {
        blocked: !orderId || Boolean(current.code),
        title: t('Estimated surcharge'),
        status: !orderId ? t('Enter an order ID') : current.code ? label(reason[current.code]) : '',
        amount: !orderId || current.code ? undefined : current.amount,
      }
  const status = (
    <div id="order-status" role="status" className={result.blocked ? 'notice error' : 'notice'}>
      {result.status}
    </div>
  )

  function example(mode: 'category' | 'expired' | 'valid') {
    const other = feed.key === 'ltl' ? 'container' : 'ltl'
    setAttempt(undefined)
    setShipment(mode === 'category' ? other : feed.key)
    setDate(mode === 'expired' ? nextDay(latest.end!) : latest.start!)
    if (offline) {
      setOrder(unusedOrder(data.paid))
      setAmount('1000')
    }
  }
  function simulate() {
    if (!orderId) return
    setAttempt(current)
    if (current.code) {
      log(event(feed, 'Payment blocked', `${orderId} · ${reason[current.code]}`, 'warn'))
      return
    }
    recordPaid(orderId)
    log(event(feed, 'Payment simulated', `${orderId} · ${formatUnits(current.amount)} USDC`, 'ok'))
  }

  return (
    <div className="play-grid">
      <section className="panel" onChange={() => setAttempt(undefined)}>
        <h2>
          <Truck />
          {t('Freight order')}
        </h2>
        <label>
          {t('Rate oracle')}
          <select
            value={feed.id}
            onChange={(e) => {
              const next = list.find((item) => item.id === e.target.value)
              if (!next) return
              setSelected(next.id)
              setShipment(next.key)
              setDate(next.chain?.confirmed?.start ?? next.readings[0].start ?? '')
              setAttempt(undefined)
            }}
          >
            {list.map((f) => (
              <option key={f.id} value={f.id}>
                {displayName(f)} · {f.chain ? '#' + f.chain.id : f.id.slice(-4)}
              </option>
            ))}
          </select>
        </label>
        <div className="two-field">
          <label>
            {t('Order ID')}
            <input
              required
              placeholder={t('Enter an order ID')}
              aria-invalid={!orderId}
              aria-describedby={!orderId ? 'order-status' : undefined}
              value={order}
              maxLength={38}
              onChange={(e) => setOrder(e.target.value)}
            />
          </label>
          <label>
            {offline ? t('Base amount (USDC)') : t('Base amount (test XLM)')}
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
        </div>
        <div className="two-field">
          <label>
            {t('Shipment type')}
            <select value={shipment} onChange={(e) => setShipment(e.target.value as Key)}>
              <option value="container">{t('Container · 705')}</option>
              <option value="ltl">LTL</option>
            </select>
          </label>
          <label>
            {t('Service date')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <div className="examples">
          <span>{t('Try')}</span>
          <button onClick={() => example('category')}>{t('Wrong category')}</button>
          <button onClick={() => example('expired')}>{t('Expired rate')}</button>
          <button onClick={() => example('valid')}>{t('Valid order')}</button>
        </div>
        {result.status && status}
        {offline && (
          <button className="primary wide" disabled={!orderId} onClick={simulate}>
            <FlaskConical />
            {paid ? t('Test duplicate payment') : t('Simulate payment')}
          </button>
        )}
      </section>
      <section className="panel">
        <h2>
          <ShieldCheck />
          {t('Consumer checks')}
        </h2>
        <div className="metric">
          <div className="small-title">
            {result.title}
            {!result.blocked && ` · ${valueText(feed.key, r.value)}%`}
          </div>
          <div className="large">
            {result.amount === undefined ? '—' : amountText(result.amount)}
          </div>
          {offline && (
            <span
              aria-hidden="true"
              className={'simulated-seal' + (attempt?.code === 0 ? ' impressed' : '')}
            >
              {t('Simulated')}
            </span>
          )}
        </div>

        {offline ? (
          <p className="hint">
            {t(
              'The simulation runs the same Rust rules as the contract, in your browser and without funds.',
            )}
          </p>
        ) : (
          <TestnetPayment
            key={JSON.stringify([feed.id, orderId, shipment, date, base])}
            feed={feed}
            order={{ id: orderId, shipment, date, amount: base }}
            log={log}
          />
        )}
        <Evidence r={readingFor(feed, date) ?? feed.readings[0]} k={feed.key} />
        {date && <SourceCheck feed={feed} date={date} />}
        <button className="wide" onClick={viewProof}>
          <ShieldCheck />
          {t('View a previous Testnet payment')}
          <ArrowRight />
        </button>
      </section>
    </div>
  )
}

const containerRate = { key: 'container' as const }

/**
 * The payment example. Its first visit has no rate to pay with, so one button brings the
 * public container rate: the service already keeps that oracle, and nothing new is registered.
 */
export function Playground(props: Props) {
  const { workspace, openCreate } = props
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState('')
  const freight = workspace.data.feeds.filter((f) => isFreight(f.key))
  const missing = !offline && !freight.length
  // The page is read while the visitor looks at the button, so the rate comes sooner.
  const early = useRef<ReturnType<typeof read>>(undefined)
  useEffect(() => {
    if (missing) early.current ??= read(containerRate, false)
  }, [missing])
  if (offline || freight.some(onChain)) return <Orders key={freight.find(onChain)?.id} {...props} />
  // The rate was asked for and Testnet has not answered yet.
  const waiting = loading || freight.some((f) => !f.chainError && workspace.busy.includes(f.id))
  // A rate that was brought but could not be published is tried again, not brought twice.
  const stuck = freight.find((f) => f.chainError)
  const problem = failed || stuck?.chainError
  async function bringRate() {
    setLoading(true)
    setFailed('')
    try {
      const { name, interval } = sources.container
      const reading =
        (await early.current?.catch(() => undefined)) ?? (await read(containerRate, false))
      early.current = undefined
      workspace.add([makeFeed(containerRate, name, interval, reading, { inForce: true })])
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Source unavailable.')
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="empty">
      <Truck />
      {t('This example pays the fuel surcharge of a freight order from a rate on Testnet.')}
      <button
        className="primary"
        disabled={waiting}
        onClick={() => void (stuck ? workspace.publish(stuck) : bringRate())}
      >
        {waiting ? <RefreshCw className="spin" /> : <ArrowRight />}
        {waiting ? t('Bringing the rate…') : t('Use the public container rate')}
      </button>
      <button className="flat" disabled={waiting} onClick={openCreate}>
        {t('Publish a rate of my own')}
      </button>
      {problem && <Problem text={problem} />}
    </div>
  )
}
