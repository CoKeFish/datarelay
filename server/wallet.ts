// Lets a person own oracles with a passkey wallet. A wallet is a contract, so it has no
// account to pay fees from: it signs only its consent, and this server builds the
// transaction, pays the fee and submits it. Nothing here can spend what the wallet holds.
import {
  Address,
  Operation,
  TransactionBuilder,
  scValToNative,
  xdr,
  type Keypair,
} from '@stellar/stellar-sdk'
import { networkPassphrase, rpcServer, walletWasmHash } from '../src/chain'
import { numbered, undone } from '../src/undone'
import { note } from './log'

/**
 * The most this server pays to deploy one wallet, in stroops: 10 test XLM. A wallet cost 2.4
 * on December 20, 2026, and the network fee rises and falls with demand.
 */
const mostToDeploy = 100_000_000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** Why the network refused a transaction before applying it, as its own code says. */
function refusalOf(sent: { errorResult?: { result?: { type?: unknown } } }) {
  const outer = sent.errorResult?.result as { type?: string; value?: unknown } | undefined
  const inner = (outer?.value as { result?: { result?: { type?: string } } } | undefined)?.result
    ?.result?.type
  return [outer?.type, inner].filter(Boolean).join(' · ') || 'no code'
}

/** Wait until Testnet has applied a transaction, and return what it returned. */
async function applied(hash: string) {
  for (let i = 0; i < 40; i++) {
    const found = await rpcServer.getTransaction(hash)
    if (found.status === 'SUCCESS') return found.returnValue
    if (found.status === 'FAILED') throw undone(hash, found)
    await wait(1000)
  }
  throw Error('Testnet did not confirm the transaction in time.')
}

/** The address an authorization entry speaks for, if it carries its own signature. */
function signerOf(entry: xdr.SorobanAuthorizationEntry) {
  const { credentials } = entry
  // A source-account entry would be signed by this server. None may get through.
  if (credentials.type === 'sorobanCredentialsSourceAccount') return
  const bound = credentials.value as { address: xdr.ScAddress }
  return Address.fromScAddress(bound.address).toString()
}
const callOf = (entry: xdr.SorobanAuthorizationEntry) => entry.rootInvocation.toXDR('base64')

/**
 * Pay for the creation of a passkey wallet. The request arrives as a transaction that only
 * carries the call: its creation of one contract, and the consent of the deployer that the
 * wallet address derives from. This server puts that call in a transaction of its own. It
 * accepts nothing but the wallet code named in `walletWasmHash`.
 */
export async function deployWallet(payer: Keypair, carried: string) {
  const carrier = TransactionBuilder.fromXDR(carried, networkPassphrase)
  if ('innerTransaction' in carrier) throw Error('Send the wallet transaction itself.')
  const [op] = carrier.operations
  if (carrier.operations.length !== 1 || op.type !== 'invokeHostFunction')
    throw Error('This is not the creation of a wallet.')
  const fn = op.func
  if (fn.type !== 'hostFunctionTypeCreateContractV2')
    throw Error('This is not the creation of a wallet.')
  const code = fn.createContractV2.executable
  if (code.type !== 'contractExecutableWasm' || code.wasmHash.toXDR('hex') !== walletWasmHash)
    throw Error('Only a passkey wallet can be created here.')
  const auth = op.auth ?? []
  // The consent must be the deployer's own. This server never signs for the call.
  if (auth.some((entry) => [undefined, payer.publicKey()].includes(signerOf(entry))))
    throw Error('This wallet cannot be created here.')
  const { hash } = await submit(payer, fn, auth, mostToDeploy)
  return hash
}

/** Put a call in a transaction of this server, which pays its fee, and wait for the result. */
async function submit(
  payer: Keypair,
  func: xdr.HostFunction,
  auth: xdr.SorobanAuthorizationEntry[],
  most = Infinity,
) {
  const account = await rpcServer.getAccount(payer.publicKey())
  const draft = new TransactionBuilder(account, { fee: '100000', networkPassphrase })
    .addOperation(Operation.invokeHostFunction({ func, auth }))
    .setTimeout(90)
    .build()
  // Simulating with the signatures in place counts what verifying them costs.
  const ready = await rpcServer.prepareTransaction(draft)
  if (Number(ready.fee) > most)
    throw Error('The network fee is high right now. Try again in a minute.')
  ready.sign(payer)
  const sent = await rpcServer.sendTransaction(ready)
  if (sent.status === 'ERROR') throw Error(`Testnet refused the transaction (${refusalOf(sent)}).`)
  const returned = await applied(sent.hash)
  return { hash: sent.hash, result: returned ? scValToNative(returned) : undefined }
}

/**
 * What a wallet has to sign before a call can be sent: the entries that a simulation
 * asked of it. Anything else in the call means it is not the wallet's to authorize.
 */
export function consentNeeded(auth: xdr.SorobanAuthorizationEntry[], wallet: string) {
  if (!auth.length || auth.some((entry) => signerOf(entry) !== wallet))
    throw Error('This call needs a signature that the wallet cannot give.')
  return auth.map((entry) => entry.toXDR('base64'))
}

/**
 * Send a call that a wallet signed. Every signed entry must be for the same call that was
 * prepared and from the same wallet. This server only adds the fee. What the wallet signed
 * names its call and no oracle number, so it still serves if the number is taken first.
 */
export async function sendSigned(
  payer: Keypair,
  func: xdr.HostFunction,
  asked: string[],
  signed: string[],
  wallet: string,
) {
  if (signed.length !== asked.length) throw Error('Sign every part of the request.')
  const auth = signed.map((text, i) => {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(text, 'base64')
    const original = xdr.SorobanAuthorizationEntry.fromXDR(asked[i], 'base64')
    if (signerOf(entry) !== wallet || callOf(entry) !== callOf(original))
      throw Error('The signature is for another request.')
    return entry
  })
  return numbered(
    () => submit(payer, func, auth),
    (lost) => note('wallet/submit, sent again', lost),
  )
}
