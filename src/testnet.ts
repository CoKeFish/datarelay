// Everything the browser sends to Stellar Testnet.
import { Keypair } from '@stellar/stellar-sdk'
import bridge from '../contracts/deployments/bridge.json'
import {
  buildRule,
  connect,
  connectReader,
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
import {
  callServer,
  canPublish,
  formatUnits,
  feedMaxAge,
  onChain,
  tokenUnits,
  type ChainState,
  type Feed,
} from './engine'
import { encodeSource } from './recipe'
import { checkRule, type CheckKey } from './source-check'
import {
  confirmedValue,
  dayNumber,
  decimalsOf,
  defaultChange,
  limitsFor,
  maxAgeSeconds,
  needsPublication,
  symbolOf,
} from './rule'
import type { Reading } from './sources'
import { numbered } from './undone'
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

/** The address of that account, if this browser already has one. Nothing is created. */
export function savedTestAddress(store: KeyStore = localStorage) {
  const saved = store.getItem(keyName)
  return saved ? Keypair.fromSecret(saved).publicKey() : undefined
}

/** Address of the DataRelay publisher, or nothing when this server has no key. */
async function serviceAddress(): Promise<string | undefined> {
  const response = await fetch('/api/service', { signal: AbortSignal.timeout(8000) }).catch(
    () => null,
  )
  const body = response?.ok ? await response.json().catch(() => null) : null
  return body?.address ?? undefined
}
type ServicePublication = {
  reading: Reading
  version: number
  seq: string
  tx: string
  observedAt?: number
  unchanged?: boolean
}
async function publishByService<T = ServicePublication>(target: string): Promise<T> {
  const response = await callServer('publish?' + target, 60000, { method: 'POST' })
  const body = await response.json()
  if (!response.ok) throw Error(body.error ?? 'The publishing service is unavailable.')
  return body
}

function ruleFor(feed: Feed, publisher: string) {
  const limits = limitsFor(feed, feed.baseline, feed.maxChange)
  return buildRule(feed, publisher, __PARSER_SHA__, limits, maxAgeSeconds(feed.interval))
}
async function register(
  feed: Feed,
  registry: Registry,
  owner: string,
): Promise<Pick<ChainState, 'id' | 'ruleHash' | 'publisher'>> {
  // Without a service, this page publishes what it reads while it stays open.
  const publisher = (await serviceAddress()) ?? owner
  const rule = await ruleFor(feed, publisher)
  const { result } = await numbered(() => send(registry.register_feed({ owner, rule })))
  return { id: String(result), ruleHash: toHex(rule.rule_hash), publisher }
}

/**
 * Register the feed once, then publish a reading. The DataRelay service reads the source
 * itself and keeps the oracle updated after the page closes. `saved` runs as soon as the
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
  const base = {
    registry: registryId,
    owner,
    publisher,
    id,
    ruleHash,
    maxAge: feedMaxAge(feed),
    group: feed.chain?.group,
  }
  if (!known) saved({ ...base, version: 1, seq: '0', observedAt: 0, tx: '' })

  if (publisher !== owner) {
    const { reading, unchanged, ...published } = await publishByService('id=' + id)
    return {
      chain: {
        ...base,
        observedAt: reading.time,
        ...published,
        ...(unchanged
          ? { checkedAt: reading.time, tx: feed.chain?.seq === published.seq ? feed.chain.tx : '' }
          : {}),
      },
      reading,
    }
  }
  const reading = feed.readings[0]
  const { result: current } = await registry.get_feed({ id: BigInt(id) })
  const next = nextReading(BigInt(id), current, feed, reading)
  base.maxAge = Number(current.rule.max_age)
  if (current.seq > 0n) {
    const { result: previous } = await registry.get_latest({ id: BigInt(id) })
    if (previous && !needsPublication(previous, next, base.maxAge)) {
      return {
        reading,
        chain: {
          ...base,
          version: previous.version,
          seq: String(previous.seq),
          observedAt: Number(previous.observed_at) * 1000,
          checkedAt: reading.time,
          tx: feed.chain?.seq === String(previous.seq) ? feed.chain.tx : '',
        },
      }
    }
  }
  await ledgerReaches(Number(next.observed_at))
  const { hash: tx } = await send(registry.publish({ publisher: owner, reading: next }))
  const { version } = current
  return {
    chain: { ...base, version, seq: String(next.seq), observedAt: reading.time, tx },
    reading,
  }
}

export type Published = { id: string; chain: ChainState; reading: Reading }
/**
 * Create a composite oracle: one transaction registers its members and the group that
 * reads them together, and a second one publishes all their readings. `saved` runs as
 * soon as the group exists, so a failed publication can be retried member by member.
 */
export async function publishGroup(
  members: Feed[],
  signer: Signer,
  saved: (id: string, chain: ChainState) => void = () => {},
): Promise<Published[]> {
  if (!members.every(canPublish)) throw Error('Fetch a live reading of every member first.')
  const registry = await connect<Registry>(registryId, signer)
  const owner = signer.publicKey
  const publisher = (await serviceAddress()) ?? owner
  const rules = await Promise.all(members.map((feed) => ruleFor(feed, publisher)))
  const name = symbolOf(members[0].group?.name ?? '', 'composite')
  const call = { owner, name, rules }
  const { result: groupId } = await numbered(() => send(registry.create_group(call)))
  const { result: group } = await registry.get_group({ id: groupId })
  const chains = members.map((_, i): ChainState => ({
    registry: registryId,
    owner,
    publisher,
    group: String(groupId),
    maxAge: maxAgeSeconds(members[i].interval),
    id: String(group.feeds[i]),
    ruleHash: toHex(rules[i].rule_hash),
    version: 1,
    seq: '0',
    observedAt: 0,
    tx: '',
  }))
  members.forEach((feed, i) => saved(feed.id, chains[i]))

  if (publisher !== owner) {
    const published = await publishByService<ServicePublication[]>('group=' + groupId)
    return members.map(({ id }, i) => {
      const { reading, unchanged, ...rest } = published[i]
      return {
        id,
        reading,
        chain: {
          ...chains[i],
          observedAt: reading.time,
          ...rest,
          ...(unchanged ? { checkedAt: reading.time } : {}),
        },
      }
    })
  }
  const fresh = { seq: 0n, version: 1 }
  const readings = members.map((feed, i) =>
    nextReading(group.feeds[i], fresh, feed, feed.readings[0]),
  )
  await ledgerReaches(Math.max(...readings.map((r) => Number(r.observed_at))))
  const { hash: tx } = await send(registry.publish_batch({ publisher: owner, readings }))
  return members.map(({ id, readings: [reading] }, i) => ({
    id,
    reading,
    chain: { ...chains[i], seq: '1', tx, observedAt: reading.time },
  }))
}

/**
 * Ask the service to create public oracles. It owns them and keeps them updated, so this
 * browser needs no account and no key. An oracle that already exists is reused, with a new
 * reading.
 */
export async function createPublic(members: Feed[]): Promise<Published[]> {
  if (!members.every(canPublish)) throw Error('Fetch a live reading before publishing.')
  const response = await callServer('create', 90000, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(wantedOf(members)),
  })
  const body = await response.json()
  if (!response.ok) throw Error(body.error ?? 'The publishing service is unavailable.')
  return madeBy(members, body)
}
/** What to ask the service for: the sources and settings of these oracles, never a value. */
export function wantedOf(members: Feed[]) {
  const [first] = members
  const web = members.find((member) => member.key === 'web')
  return {
    items: members.map((feed) =>
      feed.web ? { source: encodeSource(feed.web), unit: feed.web.unit } : { key: feed.key },
    ),
    minutes: first.interval,
    change: web?.maxChange === undefined ? defaultChange : web.maxChange,
    group: members.length > 1 ? first.group?.name : undefined,
    inForce: members.every((feed) => feed.inForce) || undefined,
  }
}
type Made = ServicePublication &
  Pick<ChainState, 'id' | 'ruleHash' | 'reused' | 'renewed' | 'confirmed'>
export type Creation = { owner: string; publisher: string; group?: string; feeds: Made[] }
/** The state of each oracle after the service created it, whoever owns it. */
export function madeBy(members: Feed[], made: Creation): Published[] {
  return members.map(({ id }, i) => {
    const {
      reading,
      ruleHash,
      version,
      seq,
      tx,
      observedAt,
      reused,
      renewed,
      confirmed,
      id: feedId,
    } = made.feeds[i]
    const chain: ChainState = {
      registry: registryId,
      owner: made.owner,
      publisher: made.publisher,
      public: made.owner === made.publisher,
      group: made.group,
      id: feedId,
      ruleHash,
      version,
      seq,
      reused,
      renewed,
      confirmed: reused ? (confirmed ?? null) : undefined,
      observedAt: reused ? (observedAt ?? 0) : reading.time,
      maxAge: maxAgeSeconds(members[i].interval),
      tx,
    }
    return { id, reading, chain }
  })
}

/** A local scrape cannot renew a freight quote. Only the registry can confirm its age. */
export async function confirmedChain(chain: ChainState, origin: Feed): Promise<ChainState> {
  if (chain.registry !== registryId) return chain
  const client = await connectReader<Registry>(registryId)
  const { result: last } = await client.get_latest({ id: BigInt(chain.id) })
  if (!last || last.version !== chain.version)
    return { ...chain, confirmed: null, observedAt: 0, tx: '' }
  const seq = String(last.seq)
  return {
    ...chain,
    seq,
    confirmed: confirmedValue(last, decimalsOf(origin.key)),
    observedAt: Number(last.observed_at) * 1000,
    tx: seq === chain.seq ? chain.tx : '',
  }
}

/** Fetch from Stellar RPC directly, without going through the publication service. */
export async function sourceObservation(chain: ChainState, key: CheckKey, date?: string) {
  if (chain.registry !== registryId) throw Error('Unknown registry')
  const client = await connectReader<Registry>(registryId)
  const id = BigInt(chain.id)
  const [{ result: feed }, { result: reading }] = await Promise.all([
    client.get_feed({ id }),
    date ? client.get_for_day({ id, day: dayNumber(date) }) : client.get_latest({ id }),
  ])
  return checkRule(key, chain, feed, toHex(feed.rule.rule_hash), reading, date)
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
        max_age: BigInt(feedMaxAge(feed)),
      },
    }),
  )
  return { amount: formatUnits(result), hash }
}
