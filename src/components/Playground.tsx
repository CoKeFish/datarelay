import { useState } from 'react'
import { ArrowRight, ArrowUpRight, FlaskConical, RefreshCw, ShieldCheck, Truck } from 'lucide-react'
import { event, formatUnits, onChain, quote, readingFor, type Feed } from '../engine'
import { txUrl } from '../format'
import { reason } from '../reasons'
import { isFreight, valueText, type FreightKey, type Key } from '../sources'
import type { Workspace } from '../useWorkspace'
import { Evidence } from './ui'

const usdc = (units: bigint) => formatUnits(units) + ' USDC'
const nextDay = (iso: string) => new Date(Date.parse(iso) + 86400000).toISOString().slice(0, 10)
function unusedOrder(paid: string[]) {
  let n = 1001
  while (paid.includes('DR-' + n)) n++
  return 'DR-' + n
}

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
      const text = e instanceof Error ? e.message : 'Payment failed.'
      setPayment({ state: 'refused', text })
      log(event(feed, 'Testnet refused payment', `${order.id} · ${text}`, 'warn'))
    }
  }
  if (!onChain(feed))
    return (
      <p className="hint">
        Publish this oracle to Testnet from its detail view to settle the order in the real
        contract.
      </p>
    )
  const busy = payment?.state === 'busy'
  return (
    <>
      <button className="wide" disabled={busy || !order.id} onClick={pay}>
        {busy ? <RefreshCw className="spin" /> : <ShieldCheck />}
        {busy ? 'Waiting for Testnet…' : 'Pay on Testnet with test XLM'}
      </button>
      {payment?.state === 'refused' && (
        <div className="notice error" role="alert">
          Contract: {payment.text}
        </div>
      )}
      {payment?.state === 'paid' && (
        <div className="notice" role="status">
          Paid {payment.amount} test XLM.{' '}
          <a href={txUrl(payment.hash)} target="_blank" rel="noreferrer">
            View transaction <ArrowUpRight size={13} />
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
  const [order, setOrder] = useState('DR-1001')
  const [receipt, setReceipt] = useState<bigint>()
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
  const latest = feed.readings[0]
  const r = readingFor(feed, date) ?? latest
  const orderId = order.trim()
  const paid = data.paid.includes(orderId)
  // A reading can be newer than the last tick of the clock.
  const current = quote(feed, shipment, date, amount, paid, Math.max(now, latest.time))
  const blocked = current.code !== 0 && receipt === undefined

  function example(mode: 'category' | 'expired' | 'valid') {
    const other = feed.key === 'ltl' ? 'container' : 'ltl'
    setReceipt(undefined)
    setShipment(mode === 'category' ? other : feed.key)
    setDate(mode === 'expired' ? nextDay(latest.end!) : latest.start!)
    setOrder(unusedOrder(data.paid))
    setAmount('1000')
  }
  function simulate() {
    if (current.code) {
      setReceipt(undefined)
      log(event(feed, 'Payment blocked', `${orderId} · ${reason[current.code]}`, 'warn'))
      return
    }
    setReceipt(current.amount)
    recordPaid(orderId)
    log(event(feed, 'Payment simulated', `${orderId} · ${usdc(current.amount)}`, 'ok'))
  }
  const status = blocked
    ? reason[current.code]
    : receipt === undefined
      ? 'Ready to simulate. The rate applies to this order.'
      : `Payment simulated for ${orderId}. Try paying again to test duplicate protection.`

  return (
    <div className="play-grid">
      <section className="panel" onChange={() => setReceipt(undefined)}>
        <h3>
          <Truck />
          Freight order
        </h3>
        <label>
          Rate oracle
          <select value={feed.id} onChange={(e) => setSelected(e.target.value)}>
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
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
        </div>
        <div className="two-field">
          <label>
            Shipment type
            <select value={shipment} onChange={(e) => setShipment(e.target.value as Key)}>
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
        <button className="primary wide" disabled={!orderId} onClick={simulate}>
          <FlaskConical />
          {paid ? 'Test duplicate payment' : 'Simulate payment'}
        </button>
      </section>
      <section className="panel">
        <h3>
          <ShieldCheck />
          Consumer checks
        </h3>
        <div className="metric">
          <div className="small-title">
            {receipt === undefined ? 'Eligible surcharge' : 'Simulated surcharge'} ·{' '}
            {valueText(feed.key, r.value)}%
          </div>
          <div className="large">{usdc(receipt ?? current.amount)}</div>
          <span
            aria-hidden="true"
            className={'simulated-seal' + (receipt !== undefined ? ' impressed' : '')}
          >
            Simulated
          </span>
        </div>
        <div aria-live="polite" className={'notice ' + (blocked ? 'error' : '')}>
          {status}
        </div>
        <Evidence r={r} k={feed.key} />
        <p className="hint">
          The simulation runs the same Rust rules as the contract, in your browser and without
          funds.
        </p>
        <TestnetPayment
          key={feed.id}
          feed={feed}
          order={{ id: orderId, shipment, date, amount }}
          log={log}
        />
        <button className="wide" onClick={viewProof}>
          <ShieldCheck />
          View Testnet proof
          <ArrowRight />
        </button>
      </section>
    </div>
  )
}
