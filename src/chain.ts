// Testnet access shared by the browser and the publishing service.
import {
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  contract,
  rpc,
  type xdr,
} from '@stellar/stellar-sdk'
import bridge from '../contracts/deployments/bridge.json'
import { reason } from './reasons'
import { definition, rulePreimage, toObservation, type Limits, type Origin } from './rule'
import type { Reading } from './sources'
import { Refused, Undone, undone } from './undone'

// Nothing here can reach an account that holds real money.
export const rpcUrl = 'https://soroban-testnet.stellar.org'
export const networkPassphrase = Networks.TESTNET
const friendbot = 'https://friendbot.stellar.org/?addr='
const server = new rpc.Server(rpcUrl)
export const rpcServer = server
export const registryId = bridge.contracts.registry.id
/** The smart-wallet code of a passkey wallet: the one passkey-kit 0.20 names as canonical. */
export const walletWasmHash = '97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e'
export const freightId = bridge.contracts.freight.id

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
export async function digest(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}
export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
export const fromHex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16))

/** Anything that can sign. A browser wallet only has to provide these three members. */
export type Signer = { publicKey: string } & ReturnType<typeof contract.basicNodeSigner>
export const signerFor = (keypair: Keypair): Signer => ({
  publicKey: keypair.publicKey(),
  ...contract.basicNodeSigner(keypair, networkPassphrase),
})

const exists = (address: string) =>
  server.getAccount(address).then(
    () => true,
    () => false,
  )
/** Friendbot creates the account the first time. Later calls find it and return. */
export async function fund(address: string, ask: typeof fetch = fetch, pause = wait) {
  if (await exists(address)) return
  // Two clicks can ask for the same account at once, and Friendbot refuses the second
  // while it funds the first. Look again before trying once more.
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await ask(friendbot + address, { signal: AbortSignal.timeout(45000) }).catch(
      () => undefined,
    )
    if (response?.ok) break
    await pause(1500 * (attempt + 1))
    if (await exists(address)) return
    if (attempt === 2) throw Error('Friendbot could not fund the test account. Try again.')
  }
  for (let i = 0; i < 20; i++) {
    if (await exists(address)) return
    await pause(1000)
  }
  throw Error('The test account is not ready yet. Try again.')
}

/** Test USDC of Testnet. Deposits are held in it. It has no value. */
export const testDollar = new Asset(
  'USDC',
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
)
/** A token amount as the network writes it: seven decimals. */
const amountText = (units: bigint) => {
  const digits = units.toString().padStart(8, '0')
  return digits.slice(0, -7) + '.' + digits.slice(-7)
}
/** Send operations that need no contract, signed by their own account. */
async function sendPlain(signer: Signer, operations: xdr.Operation[]) {
  const account = await server.getAccount(signer.publicKey)
  const builder = new TransactionBuilder(account, { fee: '1000', networkPassphrase })
  for (const operation of operations) builder.addOperation(operation)
  const { signedTxXdr } = await signer.signTransaction(builder.setTimeout(90).build().toXDR())
  const sent = await server.sendTransaction(
    TransactionBuilder.fromXDR(signedTxXdr, networkPassphrase),
  )
  if (sent.status === 'ERROR') throw Error('Testnet refused the transaction.')
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 })
  if (done.status !== 'SUCCESS') throw Error('Testnet did not confirm the transaction.')
  return sent.hash
}
/**
 * Let an account hold test USDC, and bring it up to `need` units of 0.0000001 by buying
 * the rest with its test XLM on the exchange of Testnet. Nothing is sent when it has enough.
 */
export async function holdDollars(signer: Signer, need = 0n) {
  // An account that cannot hold the asset yet has no balance to report: the node says "not found".
  const held = await server.getAssetBalance(signer.publicKey, testDollar).catch((error) => {
    if (/not found/i.test(String(error?.message))) return undefined
    throw error
  })
  const has = held?.balanceEntry ? BigInt(held.balanceEntry.amount) : undefined
  if (has !== undefined && has >= need) return
  const operations = [Operation.changeTrust({ asset: testDollar })]
  const missing = need - (has ?? 0n)
  if (missing > 0n)
    operations.push(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        // Test XLM is free. The limit only stops a broken market from taking all of it.
        sendMax: amountText(missing * 50n + 100_000_000n),
        destination: signer.publicKey,
        destAsset: testDollar,
        destAmount: amountText(missing),
      }),
    )
  await sendPlain(signer, operations).catch(() => {
    throw Error('Could not get test USDC on Testnet. Try again.')
  })
}

type Sent<T> = {
  result: T
  sendTransactionResponse?: { hash: string }
  getTransactionResponse?: {
    status?: string
    resultXdr?: { feeCharged?: bigint } | string
    diagnosticEventsXdr?: unknown[]
  }
}
type Prepared<T> = { result: T; signAndSend: () => Promise<Sent<T>> }
type Call<T> = (args?: Record<string, unknown>) => Promise<Prepared<T>>
export type ChainFeed = {
  owner: string
  seq: bigint
  version: number
  paused: boolean
  rule: {
    source: string
    publisher: string
    category: string
    unit: string
    decimals: number
    rule_hash: Uint8Array
    min: bigint
    max: bigint
    max_age: bigint
    max_delta: bigint
  }
}
export type Observation = ReturnType<typeof toObservation> & {
  feed_id: bigint
  version: number
  seq: bigint
  evidence: Uint8Array
}
export type Registry = {
  register_feed: Call<bigint>
  install_feeds: Call<bigint[]>
  feed_count: Call<bigint>
  get_feed: Call<ChainFeed>
  create_group: Call<bigint>
  group_count: Call<bigint>
  feed_id: Call<bigint | undefined>
  get_history: Call<Observation | undefined>
  get_group: Call<{ owner: string; name: string; feeds: bigint[] }>
  get_latest: Call<Observation | undefined>
  get_for_day: Call<Observation | undefined>
  publish: Call<void>
  publish_batch: Call<void>
}
export type Freight = { settle: Call<bigint> }

/** The client reads the interface from the deployed contract, so both always agree. */
export async function connect<T>(contractId: string, signer: Signer) {
  const client = await contract.Client.from({ contractId, rpcUrl, networkPassphrase, ...signer })
  return client as unknown as T
}

/** A client that only reads. Simulating needs the address of an account that exists. */
export async function connectReader<T>(contractId: string, publicKey: string = bridge.owner) {
  const client = await contract.Client.from({ contractId, rpcUrl, networkPassphrase, publicKey })
  return client as unknown as T
}

/** Turn a contract error code into the sentence that the playground shows for it. */
function explain(error: unknown): Error {
  if (error instanceof Undone) return error
  const text = error instanceof Error ? error.message : String(error)
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(text)?.[1])
  if (reason[code]) return new Refused(reason[code], code)
  return Error('Testnet rejected the transaction. ' + text.slice(0, 160))
}
export async function send<T>(prepare: Promise<Prepared<T>>) {
  try {
    const sent = await (await prepare).signAndSend()
    const hash = sent.sendTransactionResponse?.hash
    if (!hash) throw Error('No transaction hash was returned.')
    const found = sent.getTransactionResponse
    if (found?.status === 'FAILED') throw undone(hash, found)
    // What the network charged, in XLM, when the node already says so.
    const outcome = found?.resultXdr
    const charged = typeof outcome === 'object' ? outcome?.feeCharged : undefined
    const fee = charged === undefined ? undefined : Number(charged) / 10_000_000
    return { result: sent.result, hash, fee }
  } catch (error) {
    throw explain(error)
  }
}
/** The contract rejects readings from the future, and ledgers close a few seconds late. */
export async function ledgerReaches(seconds: number) {
  for (let i = 0; i < 20; i++) {
    if (Number((await server.getLatestLedger()).closeTime) >= seconds) return
    await wait(1000)
  }
  throw Error('This device clock is ahead of Testnet. Correct it and refresh the reading.')
}

export async function buildRule(
  origin: Origin,
  publisher: string,
  parserSha: string,
  limits: Limits,
  maxAge: number,
) {
  return {
    ...definition(origin),
    publisher,
    rule_hash: await digest(rulePreimage(origin, parserSha)),
    min: limits.min,
    max: limits.max,
    max_delta: limits.maxDelta,
    max_age: BigInt(maxAge),
  }
}
/** The next reading of a feed, ready to publish. */
export function nextReading(
  id: bigint,
  feed: Pick<ChainFeed, 'seq' | 'version'>,
  origin: Origin,
  reading: Reading,
) {
  return {
    ...toObservation(reading, definition(origin).decimals),
    feed_id: id,
    version: feed.version,
    seq: feed.seq + 1n,
    evidence: fromHex(reading.hash!),
  }
}
