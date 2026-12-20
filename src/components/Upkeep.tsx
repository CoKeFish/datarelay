import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import {
  publicationBudget,
  covers,
  leftOf,
  mostParts,
  partStatus,
  type Cover,
  type DepositState,
  type Plan,
} from '../deposit'
import { contractUrl, stamp } from '../format'
import { numberText, t, type Message } from '../i18n'
import { approvePart, depositOf, openDeposit, paysIt, quoteFor, sendMoney, takeBack } from '../pay'
import { Help, Problem } from './ui'

const statusNames: Record<ReturnType<typeof partStatus>, Message> = {
  paid: 'Paid to the service',
  returned: 'Returned',
  returning: 'Being returned',
  covered: 'Paid by another deposit',
  approved: 'Approved',
  delivered: 'Delivered',
  waiting: 'Waiting',
}
const money = (amount: number) => numberText(amount, 2)
const explained: Message =
  'Each publication costs a network fee. Your deposit covers these fees. It waits in an escrow of Trustless Work and is paid in parts, each one after its readings are published. You approve every part, and you can take back what is left at any time.'

/** The deposit that pays for the updates of one oracle: its parts, or the offer to open one. */
export function Upkeep({ feed, every }: { feed: number; every: number }) {
  // Nothing yet while the server is asked; `null` once it says there is no deposit.
  const [state, setState] = useState<DepositState | null>()
  // Only times in which a reading is due, and first the shortest one that is paid in parts.
  const choices = (Object.keys(covers) as Cover[]).filter((name) => covers[name] >= every)
  const usual = choices.find((name) => covers[name] >= mostParts * every) ?? choices.at(-1)
  const [cover, setCover] = useState<Cover>(usual ?? 'month')
  const [plan, setPlan] = useState<Plan>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const mine = state ? paysIt(state) : false
  // A deposit of someone else is shown, and never stops this browser from opening its own.
  const offering = state !== undefined && (!state || state.over || !mine)

  useEffect(() => {
    let stopped = false
    const load = () =>
      depositOf(feed).then(
        (found) => stopped || setState(found),
        () => stopped || setState((had) => had ?? null),
      )
    void load()
    // The service delivers a part without anyone asking. Look again while this is open.
    const timer = setInterval(() => void load(), 30000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [feed])
  useEffect(() => {
    if (!offering) return
    let stopped = false
    quoteFor(feed, cover).then(
      (found) => stopped || (setPlan(found), setError('')),
      (failed: Error) => stopped || (setPlan(undefined), setError(failed.message)),
    )
    return () => {
      stopped = true
    }
  }, [feed, cover, offering])

  async function run(work: () => Promise<DepositState>) {
    setError('')
    try {
      setState(await work())
    } catch (failed) {
      const message = failed instanceof Error ? failed.message : ''
      if (message === 'The deposit amount changed. Review the new quote.') {
        setPlan(undefined)
        setPlan(await quoteFor(feed, cover).catch(() => undefined))
        setError(t(message))
      } else setError(message)
    } finally {
      setBusy('')
    }
  }
  const step = (name: Message, params?: Record<string, number>) => setBusy(t(name, params))
  const left = state && !state.over ? leftOf(state) : []

  return (
    <>
      <h3 className="upkeep">
        {t('Pay for its updates')} <Help text={t(explained)} />
      </h3>
      {/* What someone else already finished is of no use to this visitor. */}
      {state?.funded && (mine || !state.over) && (
        <>
          <dl className="facts parts">
            {state.parts.map((part, index) => {
              const status = partStatus(part, state.seq)
              return (
                <div key={part.from}>
                  <dt>
                    {t('Readings {from} to {to}', { from: part.from, to: part.to })} ·{' '}
                    {money(part.amount)} USDC
                  </dt>
                  <dd>
                    {t(statusNames[status])}
                    {status === 'delivered' && part.claimed && mine && (
                      <button
                        type="button"
                        className="primary"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          setBusy(t('Approving…'))
                          void run(() => approvePart(state, index))
                        }}
                      >
                        {t('Approve')}
                      </button>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
          <p className="hint">
            {t('The oracle has {n} readings now.', { n: state.seq })}{' '}
            <a
              className="source-link"
              href={contractUrl(state.contract)}
              target="_blank"
              rel="noreferrer"
            >
              {t('Escrow')} {state.contract.slice(0, 4)}…{state.contract.slice(-4)}{' '}
              <ArrowUpRight size={14} />
            </a>
          </p>
          {mine && left.length > 0 && (
            <button
              type="button"
              className="wide"
              disabled={Boolean(busy)}
              onClick={() => void run(() => takeBack(state, step))}
            >
              {t('Take back what is left')}
            </button>
          )}
          {!mine && !state.over && (
            <p className="hint">
              {t(
                'Another account pays this deposit. You can open your own: a reading is paid for only once.',
              )}
            </p>
          )}
        </>
      )}
      {state && mine && !state.funded && !state.over && (
        <>
          <p className="hint">{t('The escrow exists, but its money has not arrived yet.')}</p>
          <button
            type="button"
            className="primary wide"
            disabled={Boolean(busy)}
            onClick={() => {
              setBusy(t('Sending the deposit…'))
              void run(() => sendMoney(state))
            }}
          >
            {t('Send the money')}
          </button>
        </>
      )}
      {offering && (
        <>
          <label className="field">
            {t('Number of publications')}
            <select
              value={cover}
              disabled={Boolean(busy)}
              onChange={(e) => {
                setPlan(undefined)
                setCover(e.target.value as Cover)
              }}
            >
              {choices.map((name) => (
                <option key={name} value={name}>
                  {numberText(publicationBudget(every, name))}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            {t(
              'Only changes and periodic confirmations published on Stellar count toward this deposit.',
            )}
          </p>
          {plan && (
            <>
              <dl className="facts">
                <dt>{t('Paid in parts')}</dt>
                <dd>{plan.parts.length}</dd>
                <dt>{t('Price per publication')}</dt>
                <dd>
                  {t('{fee} XLM, at {price} USD per XLM from Reflector', {
                    fee: numberText(plan.feePerReading, 4),
                    price: numberText(plan.usdPerXlm, 4),
                  })}
                </dd>
              </dl>
              <p className="hint">
                {plan.feeUpdatedAt
                  ? t('Average updated {time}.', { time: stamp(plan.feeUpdatedAt) })
                  : t('Using the fallback estimate.')}{' '}
                {t('Each part rounds up to the next cent.')}
              </p>
            </>
          )}
          <button
            type="button"
            className="primary wide"
            disabled={!plan || Boolean(busy)}
            onClick={() => plan && void run(() => openDeposit(feed, cover, plan, step))}
          >
            {plan
              ? t('Deposit {total} test USDC', { total: money(plan.total) })
              : t('Pay for its updates')}
          </button>
          <p className="hint">
            {t('Paid from the test account of this browser. Test USDC has no value.')}
          </p>
        </>
      )}
      {busy && <p className="hint">{busy}</p>}
      {error && <Problem text={error} />}
    </>
  )
}
