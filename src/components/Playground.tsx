import { t, decimalInput, label } from '../i18n'
import { useState } from 'react'
import { ArrowRight, ArrowUpRight, FlaskConical, RefreshCw, ShieldCheck, Truck } from 'lucide-react'
import { event, formatUnits, onChain, quote, readingFor, type Feed, type Quote } from '../engine'
import { txUrl, displayName, localizedValue as valueText, localizedUnits } from '../format'
import { reason } from '../reasons'
import { simulationResult, unusedOrder } from '../simulation'
import { isFreight, type FreightKey, type Key } from '../sources'
import type { Workspace } from '../useWorkspace'
import { Evidence } from './ui'

const usdc = (units: bigint) => localizedUnits(formatUnits(units)) + ' USDC'
const nextDay = (iso: string) => new Date(Date.parse(iso) + 86400000).toISOString().slice(0, 10)

type Order = { id: string; shipment: Key; date: string; amount: string }
type Payment =
  | { state: 'busy' }
  | { state: 'paid'; amount: string; hash: string }
  | { state: 'refused'; text: string }

/** Settles the same order in the deployed freight contract, with test XLM. */
function TestnetPayment({ feed, order, log }: { feed: Feed; order: Order; log: Workspace['log'] }) {
  const [payment, setPayment] = useState<Payment>()
  async function pay() {
    setPayment({ state: 'busy' })
    try {
      const { settleOrder, testAccount } = await import('../testnet')
      const { amount, hash } = await settleOrder(feed, order, await testAccount())
      setPayment({ state: 'paid', amount, hash })
      log(event(feed, 'Paid on Testnet', `${order.id} · ${amount} XLM`, 'ok'))
    } catch (e) {
      const text = e instanceof Error ? e.message : t('Payment failed.')
      setPayment({ state: 'refused', text })
      log(event(feed, 'Testnet refused payment', `${order.id} · ${text}`, 'warn'))
    }
  }
  if (!onChain(feed))
    return (
      <p className="hint">
        {t(
          'Publish this oracle to Testnet from its detail view to settle the order in the real contract.',
        )}
      </p>
    )
  const busy = payment?.state === 'busy'
  return (
    <>
      <button className="wide" disabled={busy || !order.id} onClick={pay}>
        {busy ? <RefreshCw className="spin" /> : <ShieldCheck />}
        {busy ? t('Waiting for Testnet…') : t('Pay on Testnet with test XLM')}
      </button>
      {payment?.state === 'refused' && (
        <div className="notice error" role="alert">
          {t('Contract:')} {label(payment.text)}
        </div>
      )}
      {payment?.state === 'paid' && (
        <div className="notice" role="status">
          {t('Paid')} {localizedUnits(payment.amount)} {t('test XLM.')}{' '}
          <a href={txUrl(payment.hash)} target="_blank" rel="noreferrer">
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
export function Playground({ workspace, now, id, openCreate, viewProof }: Props) {
  const { data, log, recordPaid } = workspace
  const list = data.feeds.filter((f): f is Feed & { key: FreightKey } => isFreight(f.key))
  const [selected, setSelected] = useState(id)
  const feed = list.find((f) => f.id === selected) ?? list[0]
  const [shipment, setShipment] = useState<Key>(feed?.key ?? 'container')
  const [date, setDate] = useState(feed?.readings[0].start ?? '2026-12-16')
  const [amount, setAmount] = useState('1000')
  const [order, setOrder] = useState(() => unusedOrder(data.paid))
  const [attempt, setAttempt] = useState<Quote>()
  if (!feed)
    return (
      <div className="empty">
        <Truck />
        {t('Create a freight oracle to simulate a payment.')}
        <button className="primary" onClick={openCreate}>
          {t('Create oracle')}
        </button>
      </div>
    )
  const latest = feed.readings[0]
  const r = readingFor(feed, date) ?? latest
  const orderId = order.trim()
  const paid = data.paid.includes(orderId)
  // A reading can be newer than the last tick of the clock.
  const base = decimalInput(amount)
  const current = quote(feed, shipment, date, base, paid, Math.max(now, latest.time))
  const result = simulationResult(orderId, current, attempt)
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
    setOrder(unusedOrder(data.paid))
    setAmount('1000')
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
        <h3>
          <Truck />
          {t('Freight order')}
        </h3>
        <label>
          {t('Rate oracle')}
          <select value={feed.id} onChange={(e) => setSelected(e.target.value)}>
            {list.map((f) => (
              <option key={f.id} value={f.id}>
                {displayName(f)} · {f.id.slice(-4)}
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
            {t('Base amount (USDC)')}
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
        {result.blocked && status}
        <button className="primary wide" disabled={!orderId} onClick={simulate}>
          <FlaskConical />
          {paid ? t('Test duplicate payment') : t('Simulate payment')}
        </button>
      </section>
      <section className="panel">
        <h3>
          <ShieldCheck />
          {t('Consumer checks')}
        </h3>
        <div className="metric">
          <div className="small-title">
            {result.title}
            {!result.blocked && ` · ${valueText(feed.key, r.value)}%`}
          </div>
          <div className="large">{result.amount === undefined ? '—' : usdc(result.amount)}</div>
          <span
            aria-hidden="true"
            className={'simulated-seal' + (attempt?.code === 0 ? ' impressed' : '')}
          >
            {t('Simulated')}
          </span>
        </div>
        {!result.blocked && status}
        <Evidence r={r} k={feed.key} />
        <p className="hint">
          {t(
            'The simulation runs the same Rust rules as the contract, in your browser and without funds.',
          )}
        </p>
        <TestnetPayment
          key={feed.id}
          feed={feed}
          order={{ id: orderId, shipment, date, amount: base }}
          log={log}
        />
        <button className="wide" onClick={viewProof}>
          <ShieldCheck />
          {t('View Testnet proof')}
          <ArrowRight />
        </button>
      </section>
    </div>
  )
}
