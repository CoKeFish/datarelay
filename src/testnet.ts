// Everything the browser sends to Stellar Testnet.
import { Keypair } from '@stellar/stellar-sdk'
import bridge from '../contracts/deployments/bridge.json'
import {
  buildRule,
  connect,
  digest,
  freightId,
  fromHex,
  fund,
  ledgerReaches,
  nextReading,
  registryId,
  send,
  signerFor,
  toHex,
  type Freight,
  type Registry,
  type Signer,
} from './chain'
import { canPublish, formatUnits, onChain, tokenUnits, type ChainState, type Feed } from './engine'
import { dayNumber, limitsFor, maxAgeSeconds } from './rule'
import type { Reading } from './sources'
declare const __PARSER_SHA__: string

const keyName = 'datarelay-testnet-key-v1'
type KeyStore = Pick<Storage, 'getItem' | 'setItem'>

/**
 * A disposable Testnet account kept in this browser, so that anyone can publish
 * without installing a wallet. Friendbot pays for it and its funds have no value.
 */
export async function testAccount(store: KeyStore = localStorage): Promise<Signer> {
  const saved = store.getItem(keyName)
  const keypair = saved ? Keypair.fromSecret(saved) : Keypair.random()
  if (!saved) store.setItem(keyName, keypair.secret())
  await fund(keypair.publicKey())
  return signerFor(keypair)
}

/** Address of the DataRelay publisher, or nothing when this server has no key. */
async function serviceAddress(): Promise<string | undefined> {
  const response = await fetch('/api/service', { signal: AbortSignal.timeout(8000) }).catch(
    () => null,
  )
  const body = response?.ok ? await response.json().catch(() => null) : null
  return body?.address ?? undefined
}
type ServicePublication = { reading: Reading; version: number; seq: string; tx: string }
async function publishByService(id: string): Promise<ServicePublication> {
  const response = await fetch('/api/publish?id=' + id, {
    method: 'POST',
    signal: AbortSignal.timeout(60000),
  })
  const body = await response.json()
  if (!response.ok) throw Error(body.error ?? 'The publishing service is unavailable.')
  return body
}

async function register(
  feed: Feed,
  registry: Registry,
  owner: string,
): Promise<Pick<ChainState, 'id' | 'ruleHash' | 'publisher'>> {
  // The service only reads reviewed sources. API fields are published from this page.
  const service = feed.key === 'api' ? undefined : await serviceAddress()
  const publisher = service ?? owner
  const limits = limitsFor(feed, feed.baseline)
  const maxAge = maxAgeSeconds(feed.interval)
  const rule = await buildRule(feed, publisher, __PARSER_SHA__, limits, maxAge)
  const { result } = await send(registry.register_feed({ owner, rule }))
  return { id: String(result), ruleHash: toHex(rule.rule_hash), publisher }
}

/**
 * Register the feed once, then publish a reading. Presets are handed to the DataRelay
 * service, which keeps them updated after the page closes. `saved` runs as soon as the
 * rule is on-chain, so a failed publication never registers the feed twice.
 */
export async function publishFeed(
  feed: Feed,
  signer: Signer,
  saved: (chain: ChainState) => void = () => {},
): Promise<{ chain: ChainState; reading: Reading }> {
  if (!canPublish(feed)) throw Error('Fetch a live reading before publishing.')
  const registry = await connect<Registry>(registryId, signer)
  const owner = signer.publicKey
  const known = feed.chain?.registry === registryId && feed.chain.owner === owner
  const { id, ruleHash, publisher } = known ? feed.chain! : await register(feed, registry, owner)
  const base = { registry: registryId, owner, publisher, id, ruleHash }
  if (!known) saved({ ...base, version: 1, seq: '0', observedAt: 0, tx: '' })

  if (publisher !== owner) {
    const { reading, ...published } = await publishByService(id)
    return { chain: { ...base, ...published, observedAt: reading.time }, reading }
  }
  const reading = feed.readings[0]
  const { result: current } = await registry.get_feed({ id: BigInt(id) })
  const next = nextReading(BigInt(id), current, feed, reading)
  await ledgerReaches(Number(next.observed_at))
  const { hash: tx } = await send(registry.publish({ publisher: owner, reading: next }))
  const { version } = current
  return {
    chain: { ...base, version, seq: String(next.seq), observedAt: reading.time, tx },
    reading,
  }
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
  if (!chain || !onChain(feed)) throw Error('Publish this oracle to Testnet first.')
  const day = dayNumber(order.date)
  const feedId = BigInt(chain.id)
  const registry = await connect<Registry>(registryId, signer)
  // Pin the rate of the service day. Without one, the contract explains the refusal.
  const { result: rate } = await registry.get_for_day({ id: feedId, day })
  const freight = await connect<Freight>(freightId, signer)
  const base = tokenUnits(order.amount)
  const { result, hash } = await send(
    freight.settle({
      order: {
        id: await orderNumber(order.id),
        payer: signer.publicKey,
        recipient: bridge.owner,
        feed_id: feedId,
        version: chain.version,
        seq: rate?.seq ?? BigInt(chain.seq),
        rule_hash: fromHex(chain.ruleHash),
        category: order.shipment,
        service_day: day,
        base,
        cap: base,
        expires_at: BigInt(Math.floor(Date.now() / 1000) + 900),
        max_age: BigInt(maxAgeSeconds(feed.interval)),
      },
    }),
  )
  return { amount: formatUnits(result), hash }
}
