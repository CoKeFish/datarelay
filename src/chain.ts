// Testnet access shared by the browser and the publishing service.
import { Keypair, Networks, contract, rpc } from '@stellar/stellar-sdk'
import bridge from '../contracts/deployments/bridge.json'
import { reason } from './reasons'
import { definition, rulePreimage, toObservation, type Limits, type Origin } from './rule'
import type { Reading } from './sources'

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
export async function fund(address: string) {
  if (await exists(address)) return
  const response = await fetch(friendbot + address, { signal: AbortSignal.timeout(45000) })
  if (!response.ok) throw Error('Friendbot could not fund the test account. Try again.')
  for (let i = 0; i < 20; i++) {
    if (await exists(address)) return
    await wait(1000)
  }
  throw Error('The test account is not ready yet. Try again.')
}

type Sent<T> = { result: T; sendTransactionResponse?: { hash: string } }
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
    max_age: bigint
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
  const text = error instanceof Error ? error.message : String(error)
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(text)?.[1])
  return Error(reason[code] ?? 'Testnet rejected the transaction. ' + text.slice(0, 160))
}
export async function send<T>(prepare: Promise<Prepared<T>>) {
  try {
    const sent = await (await prepare).signAndSend()
    const hash = sent.sendTransactionResponse?.hash
    if (!hash) throw Error('No transaction hash was returned.')
    return { result: sent.result, hash }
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
