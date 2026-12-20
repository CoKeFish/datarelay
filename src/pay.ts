// Paying for the updates of an oracle from this browser. The payer is the disposable
// Testnet account that the browser already keeps, with a second one that only signs
// returns. The server builds each call through Trustless Work; the accounts here sign.
import { Keypair } from '@stellar/stellar-sdk'
import { fund, holdDollars, signerFor, type Signer } from './chain'
import { leftOf, type Cover, type DepositState, type Plan } from './deposit'
import { fromServer } from './engine'
import type { Message } from './i18n'
import { savedTestAddress, testAccount } from './testnet'

const refundName = 'datarelay-testnet-refund-v1'
/** The second account of the payer. Returns need a signature that is not the payer's own. */
async function refundAccount(store: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
  const saved = store.getItem(refundName)
  const keypair = saved ? Keypair.fromSecret(saved) : Keypair.random()
  if (!saved) store.setItem(refundName, keypair.secret())
  await fund(keypair.publicKey())
  return signerFor(keypair)
}
async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify(body),
  })
  const answer = await response.json()
  if (!response.ok) throw Error(answer.error ?? 'The service is unavailable.')
  return answer
}
type ToSign = { xdr: string; signer: string }
/** Names what is happening, for the page to show. */
type Step = (name: Message, params?: Record<string, number>) => void
async function signAndSend(signer: Signer, { xdr }: ToSign) {
  const { signedTxXdr } = await signer.signTransaction(xdr)
  return post<DepositState>('deposit/send', { xdr: signedTxXdr })
}

/** The deposit of this browser on an oracle, or someone else's when it has none. */
export async function depositOf(feed: number) {
  const payer = savedTestAddress()
  const path = `deposit?feed=${feed}${payer ? '&payer=' + payer : ''}`
  return (await fromServer<{ deposit: DepositState | null }>(path, 30000)).deposit
}
export const quoteFor = (feed: number, cover: Cover) =>
  fromServer<Plan>(`deposit/quote?feed=${feed}&cover=${cover}`, 30000)
/** Whether the account kept in this browser is the payer of a deposit. */
export const paysIt = (state: DepositState) => savedTestAddress() === state.payer

/** Open a deposit and send its money. `step` names what is happening, for the page. */
export async function openDeposit(feed: number, cover: Cover, plan: Plan, step: Step) {
  step('Preparing the test account…')
  const [payer, refunder] = await Promise.all([testAccount(), refundAccount()])
  step('Getting test USDC…')
  await holdDollars(payer, BigInt(Math.round(plan.total * 1e7)))
  step('Creating the escrow…')
  const accounts = { payer: payer.publicKey, refunder: refunder.publicKey }
  const { sign } = await post<{ sign: ToSign }>('deposit/open', {
    feed,
    cover,
    total: plan.total,
    ...accounts,
  })
  step('Sending the deposit…')
  return signAndSend(payer, sign)
}
const prepare = ({ feed, contract }: DepositState, action: string, index: number) =>
  post<ToSign>('deposit/call', { feed, contract, action, index })

/** Send the money of a deposit whose escrow exists but was never paid into. */
export async function sendMoney(state: DepositState) {
  const payer = await testAccount()
  const total = state.parts.reduce((sum, part) => sum + Math.round(part.amount * 100), 0)
  await holdDollars(payer, BigInt(total) * 100_000n)
  return signAndSend(payer, await prepare(state, 'fund', 0))
}
/** Agree that a part was delivered. The service is paid right after. */
export async function approvePart(state: DepositState, index: number) {
  return signAndSend(await testAccount(), await prepare(state, 'approve', index))
}
/**
 * Take back what is left. Each part takes two signatures: the payer asks for it, and the
 * payer's second account signs the return. The service signs nothing.
 */
export async function takeBack(state: DepositState, step: Step) {
  const [payer, refunder] = await Promise.all([testAccount(), refundAccount()])
  let latest = state
  for (const { part, index } of leftOf(state)) {
    step('Returning part {n}…', { n: index + 1 })
    if (!part.disputed) await signAndSend(payer, await prepare(state, 'dispute', index))
    latest = await signAndSend(refunder, await prepare(state, 'return', index))
  }
  return latest
}
