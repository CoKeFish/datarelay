import { Keypair, Networks, contract, rpc } from '@stellar/stellar-sdk'
import bridge from '../contracts/deployments/bridge.json'
import {
  canPublish,
  formatUnits,
  isPublished,
  reason,
  tokenUnits,
  type ChainFeed,
  type Feed,
} from './engine'
import {
  dayNumber,
  definition,
  limitsFor,
  maxAgeSeconds,
  rulePreimage,
  toObservation,
} from './rule'
declare const __PARSER_SHA__: string

// Testnet only. Nothing here can reach an account that holds real money.
const rpcUrl = 'https://soroban-testnet.stellar.org'
const networkPassphrase = Networks.TESTNET
const friendbot = 'https://friendbot.stellar.org/?addr='
const server = new rpc.Server(rpcUrl)
const keyName = 'datarelay-testnet-key-v1'
const registryId = bridge.contracts.registry.id
const freightId = bridge.contracts.freight.id

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
async function digest(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}
const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16))

/** Anything that can sign. A browser wallet only has to provide these three members. */
export type Signer = { publicKey: string } & ReturnType<typeof contract.basicNodeSigner>
type KeyStore = Pick<Storage, 'getItem' | 'setItem'>

/**
 * A disposable Testnet account kept in this browser, so that anyone can publish
 * without installing a wallet. Friendbot pays for it and its funds have no value.
 */
export async function testAccount(store: KeyStore = localStorage): Promise<Signer> {
  const saved = store.getItem(keyName)
  const keypair = saved ? Keypair.fromSecret(saved) : Keypair.random()
  const publicKey = keypair.publicKey()
  if (!saved) store.setItem(keyName, keypair.secret())
  await fund(publicKey)
  return { publicKey, ...contract.basicNodeSigner(keypair, networkPassphrase) }
}
const exists = (address: string) =>
  server.getAccount(address).then(
    () => true,
    () => false,
  )
async function fund(address: string) {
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
type Call<T> = (args: Record<string, unknown>) => Promise<Prepared<T>>
type Registry = {
  register_feed: Call<bigint>
  get_feed: Call<{ seq: bigint; version: number }>
  publish: Call<void>
}
type Freight = { settle: Call<bigint> }

/** The client reads the interface from the deployed contract, so both always agree. */
async function connect<T>(contractId: string, signer: Signer) {
  const client = await contract.Client.from({ contractId, rpcUrl, networkPassphrase, ...signer })
  return client as unknown as T
}
/** Turn a contract error code into the sentence that the playground shows for it. */
function explain(error: unknown): Error {
  const text = error instanceof Error ? error.message : String(error)
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(text)?.[1])
  return Error(reason[code] ?? 'Testnet rejected the transaction. ' + text.slice(0, 160))
}
async function send<T>(prepare: Promise<Prepared<T>>) {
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
async function ledgerReaches(seconds: number) {
  for (let i = 0; i < 20; i++) {
    if (Number((await server.getLatestLedger()).closeTime) >= seconds) return
    await wait(1000)
  }
  throw Error('This device clock is ahead of Testnet. Correct it and refresh the reading.')
}

async function register(feed: Feed, registry: Registry, owner: string) {
  const { min, max, maxDelta } = limitsFor(feed, feed.baseline)
  const ruleHash = await digest(rulePreimage(feed, __PARSER_SHA__))
  const rule = {
    ...definition(feed),
    publisher: owner,
    rule_hash: ruleHash,
    min,
    max,
    max_delta: maxDelta,
    max_age: BigInt(maxAgeSeconds(feed.interval)),
  }
  const { result } = await send(registry.register_feed({ owner, rule }))
  return { id: String(result), ruleHash: toHex(ruleHash) }
}

/**
 * Register the feed once, then publish its latest accepted reading. The signer owns
 * the rule and is its publisher. `saved` runs as soon as the rule is on-chain, so a
 * failed publication can be retried without registering the feed twice.
 */
export async function publishFeed(
  feed: Feed,
  signer: Signer,
  saved: (chain: ChainFeed) => void = () => {},
): Promise<ChainFeed> {
  if (!canPublish(feed)) throw Error('Fetch a live reading before publishing.')
  const registry = await connect<Registry>(registryId, signer)
  const owner = signer.publicKey
  const known = feed.chain?.registry === registryId && feed.chain.owner === owner
  const { id, ruleHash } = known ? feed.chain! : await register(feed, registry, owner)
  const base = { registry: registryId, owner, id, ruleHash }
  if (!known) saved({ ...base, version: 1, seq: '0', observedAt: 0, tx: '' })

  const reading = feed.readings[0]
  const observation = toObservation(reading, definition(feed).decimals)
  await ledgerReaches(Number(observation.observed_at))
  const { result: current } = await registry.get_feed({ id: BigInt(id) })
  const seq = current.seq + 1n
  const { hash } = await send(
    registry.publish({
      publisher: owner,
      reading: {
        ...observation,
        feed_id: BigInt(id),
        version: current.version,
        seq,
        evidence: fromHex(reading.hash!),
      },
    }),
  )
  return { ...base, version: current.version, seq: String(seq), observedAt: reading.time, tx: hash }
}

/** The contract identifies orders by number. Derive a stable one from the visible text. */
async function orderNumber(text: string) {
  return new DataView((await digest(text)).buffer).getBigUint64(0)
}
/** Pay the surcharge in test XLM through the deployed freight contract. */
export async function settleOrder(
  feed: Feed,
  order: { id: string; shipment: string; date: string; amount: string },
  signer: Signer,
) {
  const { chain } = feed
  if (!chain || !isPublished(feed)) throw Error('Publish the latest reading to Testnet first.')
  const freight = await connect<Freight>(freightId, signer)
  const base = tokenUnits(order.amount)
  const { result, hash } = await send(
    freight.settle({
      order: {
        id: await orderNumber(order.id),
        payer: signer.publicKey,
        recipient: bridge.owner,
        feed_id: BigInt(chain.id),
        version: chain.version,
        seq: BigInt(chain.seq),
        rule_hash: fromHex(chain.ruleHash),
        category: order.shipment,
        service_day: dayNumber(order.date),
        base,
        cap: base,
        expires_at: BigInt(Math.floor(Date.now() / 1000) + 900),
        max_age: BigInt(maxAgeSeconds(feed.interval)),
      },
    }),
  )
  return { amount: formatUnits(result), hash }
}
