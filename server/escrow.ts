// Trustless Work: the escrow that holds a deposit. Its API builds each call to the escrow
// contract and returns it unsigned. Whoever the call belongs to signs it, and the API
// sends it. The state of an escrow is read from its contract, not from the API.
import { Address, TransactionBuilder, type xdr } from '@stellar/stellar-sdk'
import { connectReader, networkPassphrase, testDollar } from '../src/chain'

/** The key of this server at Trustless Work, and the address of its API. */
export type EscrowApi = { key: string; url: string }
const testApi = 'https://dev.api.trustlesswork.com'
/** The token contract of test USDC, where the balance of an escrow is read. */
const dollarContract = testDollar.contractId(networkPassphrase)

/** Read the settings. Without a key this server offers no deposits. */
export function escrowApi(key = '', url = ''): EscrowApi | undefined {
  if (!key.trim()) return
  const address = new URL(url.trim() || testApi)
  if (address.protocol !== 'https:') throw Error('TRUSTLESS_WORK_API must be an HTTPS address.')
  return { key: key.trim(), url: address.origin }
}

type Fetch = typeof fetch
/** What the API answered when it refused. Its messages are short and name the rule broken. */
function refusal(status: number, body: unknown) {
  const said = (body as { message?: unknown } | null)?.message
  const text = Array.isArray(said) ? said.join(' ') : typeof said === 'string' ? said : ''
  return Error(`Trustless Work refused (${status})${text ? ': ' + text.slice(0, 200) : '.'}`)
}

export function trustlessWork({ key, url }: EscrowApi, ask: Fetch = fetch) {
  async function post(path: string, body: unknown) {
    const response = await ask(url + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    })
    const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!response.ok || answer?.status === 'FAILED') throw refusal(response.status, answer)
    return answer ?? {}
  }
  return {
    /** Ask for a call to an escrow. The answer is a transaction that nobody signed yet. */
    async build(path: string, body: unknown) {
      const { unsignedTransaction } = await post(path, body)
      if (typeof unsignedTransaction !== 'string')
        throw Error('Trustless Work returned no transaction.')
      return unsignedTransaction
    },
    /** Send a signed transaction. Creating an escrow answers with its contract address. */
    async send(signedXdr: string) {
      const answer = await post('/helper/send-transaction', { signedXdr })
      return { contract: typeof answer.contractId === 'string' ? answer.contractId : undefined }
    },
  }
}
export type Escrows = ReturnType<typeof trustlessWork>

/** The single contract call that a transaction of the API carries. Anything else is refused. */
export function callOf(text: string) {
  const tx = TransactionBuilder.fromXDR(text, networkPassphrase)
  const [op] = 'innerTransaction' in tx ? [] : tx.operations
  if (
    'innerTransaction' in tx ||
    tx.operations.length !== 1 ||
    op?.type !== 'invokeHostFunction' ||
    op.func.type !== 'hostFunctionTypeInvokeContract'
  )
    throw Error('Trustless Work returned something other than one call to a contract.')
  const { contractAddress, functionName } = op.func.invokeContract
  return {
    tx,
    source: tx.source,
    contract: Address.fromScAddress(contractAddress).toString(),
    name: String(functionName),
    auth: op.auth ?? [],
  }
}
type Invocation = xdr.SorobanAuthorizedInvocation
const callsInside = (invocation: Invocation): boolean =>
  invocation.subInvocations.some(
    (inner) =>
      inner.function.type === 'sorobanAuthorizedFunctionTypeContractFn' || callsInside(inner),
  )
/**
 * Before this server signs: its signature must consent to that one call and to no call
 * inside it, so a transaction built elsewhere can never move what the service holds.
 */
export function consentsOnlyTo(call: ReturnType<typeof callOf>) {
  for (const { credentials, rootInvocation } of call.auth) {
    if (credentials.type !== 'sorobanCredentialsSourceAccount') continue
    const fn = rootInvocation.function
    const same =
      fn.type === 'sorobanAuthorizedFunctionTypeContractFn' &&
      Address.fromScAddress(fn.contractFn.contractAddress).toString() === call.contract
    if (!same || callsInside(rootInvocation))
      throw Error('Trustless Work returned a call that asks for more than it should.')
  }
  return call
}

/** One part of an escrow, as its contract stores it. */
export type Milestone = {
  amount: bigint
  status: string
  evidence: string
  approved: boolean
  released: boolean
  disputed: boolean
  resolved: boolean
}
type Stored = {
  amount: bigint
  status: string
  evidence: string
  // Escrows of the first version keep four flags.
  flags?: { approved: boolean; released: boolean; disputed: boolean; resolved: boolean }
  // Later ones count approvals and keep the dispute apart.
  approvals?: { target: number; approval_count: number }
  released?: boolean
  dispute?: { is_disputed: boolean; resolved: boolean }
}
/** The same facts, whichever version of the contract holds them. */
export function milestoneOf(stored: Stored): Milestone {
  const { amount, status, evidence, flags, approvals, dispute } = stored
  const base = { amount: BigInt(amount), status, evidence }
  if (flags) return { ...base, ...flags }
  return {
    ...base,
    approved: Boolean(
      approvals && approvals.target > 0 && approvals.approval_count >= approvals.target,
    ),
    released: Boolean(stored.released),
    disputed: Boolean(dispute?.is_disputed),
    resolved: Boolean(dispute?.resolved),
  }
}
type Held = { milestones: Stored[] }
// The contract answers with a result that must be opened: it holds the escrow or an error.
type EscrowContract = { get_escrow: () => Promise<{ result: Held | { unwrap: () => Held } }> }
type Token = { balance: (args: { id: string }) => Promise<{ result: bigint }> }

/** The parts of an escrow and the money it holds now, read from Testnet. */
export async function readEscrow(contract: string) {
  const [escrow, token] = await Promise.all([
    connectReader<EscrowContract>(contract),
    connectReader<Token>(dollarContract),
  ])
  const [{ result }, { result: balance }] = await Promise.all([
    escrow.get_escrow(),
    token.balance({ id: contract }),
  ])
  const held = 'unwrap' in result ? result.unwrap() : result
  return { milestones: held.milestones.map(milestoneOf), balance }
}
