// Publishes, with the key of the DataRelay service, the sources that a rule says how to read.
import { Keypair } from '@stellar/stellar-sdk'
import {
  buildRule,
  connect,
  digest,
  fund,
  ledgerReaches,
  nextReading,
  registryId,
  send,
  signerFor,
  toHex,
  type ChainFeed,
  type Observation,
  type Registry,
} from '../src/chain'
import { decodeSource, Refusal } from '../src/recipe'
import {
  definition,
  isDue,
  limitsFor,
  maxAgeSeconds,
  minimumMaxAge,
  rulePreimage,
  symbolOf,
  type Origin,
} from '../src/rule'
import { keys, type Reading } from '../src/sources'
import type { Wanted } from './create'
import { failureOf, type Failure, type SourceReader } from './read'

const batchSize = 8
/** Feeds looked at for the first time in one round. It bounds what a burst of new ones costs. */
const perRound = 400
/** Feeds of other owners that this service keeps updated, newest first. */
export const mostFollowed = 1000
/** The whole registry is looked at again after this many seconds, in case a rule changed hands. */
const lookAgain = 6 * 3600
/** Feeds asked about at the same time, so a round never floods the network node. */
const atOnce = 20
/** A single feed cannot be published again before this many seconds. */
const pauseBetween = 60

type Entry = { id: bigint; origin: Origin; feed: ChainFeed }
type Prepared = { entry: Entry; reading: Reading; next: Observation }
type Published = { reading: Reading; version: number; seq: string; tx: string }
/** What the service created for a visitor: public oracles that it owns and keeps updated. */
export type Created = {
  owner: string
  group?: string
  feeds: (Published & { id: string; ruleHash: string; reused: boolean })[]
}
const now = () => Math.floor(Date.now() / 1000)

/**
 * The feeds a service keeps updated. It remembers them instead of looking at the newest
 * few of the registry, so its oracles keep their turn however many others are registered.
 */
export function following(most = mostFollowed) {
  const ids = new Set<bigint>()
  /** Every feed up to this number was looked at. */
  let seen = 0n
  return {
    ids: () => [...ids],
    /** The numbers to look at now, at most `limit` of them. */
    next(count: bigint, limit = perRound) {
      const last = count < seen + BigInt(limit) ? count : seen + BigInt(limit)
      const fresh: bigint[] = []
      for (let id = seen + 1n; id <= last; id++) fresh.push(id)
      return fresh
    },
    /** Record what a look found. `upTo` only moves forward when every feed answered. */
    looked(upTo: bigint, mine: bigint[]) {
      if (upTo > seen) seen = upTo
      for (const id of mine) ids.add(id)
      // Past the limit the oldest give up their place.
      const sorted = [...ids].sort((a, b) => (a < b ? -1 : 1))
      for (const id of sorted.slice(0, Math.max(0, sorted.length - most))) ids.delete(id)
    },
    /** Start over from the first feed, keeping what is already followed. */
    restart() {
      seen = 0n
    },
  }
}

/**
 * One piece of work at a time, in the order asked. Every transaction of an account takes
 * its next sequence number, so two built at once collide.
 */
export function oneAtATime() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(work: () => Promise<T>): Promise<T> => {
    const mine = last.then(work)
    // A failure belongs to whoever asked. The next in line still runs.
    last = mine.catch(() => undefined)
    return mine
  }
}

/** What this deployment can read: a reviewed parser, or the recipe stored in the rule. */
function originOf({ category, source, unit }: ChainFeed['rule']): Origin | null {
  const key = keys.find((k) => k === category)
  if (key) return { key }
  const recipe = category === 'web' ? decodeSource(source) : null
  return recipe && { key: 'web', web: { ...recipe, unit } }
}

export function createService(
  secret: string,
  parserSha: string,
  readOrigin: SourceReader['readOrigin'],
) {
  const signer = signerFor(Keypair.fromSecret(secret))
  const address = signer.publicKey
  /** A round and a request can arrive together. They sign with the same key, so they take turns. */
  const inTurn = oneAtATime()
  /** What each feed got in its last publication, for the request that waited behind it. */
  const latest = new Map<bigint, { at: number; published: Published }>()
  let connection: Promise<Registry> | undefined
  function registry() {
    connection ??= connect<Registry>(registryId, signer)
    // A failed connection must not be remembered.
    connection.catch(() => (connection = undefined))
    return connection
  }

  /** Only rules whose hash matches what will be read. Others need their own publisher. */
  async function load(id: bigint): Promise<Entry | null> {
    const { result: feed } = await (await registry()).get_feed({ id })
    const origin = originOf(feed.rule)
    if (!origin || feed.rule.publisher !== address || feed.paused) return null
    const expected = toHex(await digest(rulePreimage(origin, parserSha)))
    return expected === toHex(feed.rule.rule_hash) ? { id, origin, feed } : null
  }
  async function secondsSinceCheck(id: bigint) {
    const { result } = await (await registry()).get_latest({ id })
    return result ? now() - Number(result.observed_at) : Infinity
  }
  async function prepare(entry: Entry): Promise<Prepared> {
    const { id, origin, feed } = entry
    const reading = await readOrigin(origin)
    return { entry, reading, next: nextReading(id, feed, origin, reading) }
  }
  async function publish(items: Prepared[]): Promise<Published[]> {
    const readings = items.map((item) => item.next)
    await ledgerReaches(Math.max(...readings.map((r) => Number(r.observed_at))))
    const { hash: tx } = await send(
      (await registry()).publish_batch({ publisher: address, readings }),
    )
    const at = now()
    for (const [id, entry] of latest) if (at - entry.at >= pauseBetween) latest.delete(id)
    return items.map(({ entry, reading, next }) => {
      const published = { reading, version: next.version, seq: String(next.seq), tx }
      latest.set(entry.id, { at, published })
      return published
    })
  }
  function justPublished(id: bigint) {
    const entry = latest.get(id)
    return entry && now() - entry.at < pauseBetween ? entry.published : undefined
  }

  /** One feed of its own per reviewed source. Identical rules keep their numbers. */
  async function installOwnFeeds(): Promise<bigint[]> {
    const specs = await Promise.all(
      keys.map(async (key) => ({
        name: key,
        rule: await buildRule({ key }, address, parserSha, limitsFor({ key }, 0), minimumMaxAge),
      })),
    )
    const client = await registry()
    const call = await client.install_feeds({ owner: address, specs })
    const { result: count } = await client.feed_count()
    // Simulating is free. Pay for the transaction only when a number is new.
    if (call.result.every((id) => id <= count)) return call.result
    // Someone can register a feed in between, so trust only the confirmed numbers.
    return (await send(Promise.resolve(call))).result
  }
  const followed = following()
  let lookedFrom = now()
  /** Whether this key publishes a feed, whatever its state today. */
  async function publishes(id: bigint) {
    const { result: feed } = await (await registry()).get_feed({ id })
    return feed.rule.publisher === address && originOf(feed.rule) !== null
  }
  /** Look at the feeds registered since the last round and remember the ones to update. */
  async function lookForNew() {
    if (now() - lookedFrom > lookAgain) {
      followed.restart()
      lookedFrom = now()
    }
    const { result: count } = await (await registry()).feed_count()
    const fresh = followed.next(count)
    for (let i = 0; i < fresh.length; i += atOnce) {
      const part = fresh.slice(i, i + atOnce)
      const answers = await Promise.allSettled(part.map(publishes))
      // A feed that did not answer is asked again in the next round, with all after it.
      if (answers.some((answer) => answer.status === 'rejected')) return
      const mine = part.filter((_, k) => (answers[k] as PromiseFulfilledResult<boolean>).value)
      followed.looked(part.at(-1)!, mine)
    }
  }
  async function dueFeeds(own: bigint[]) {
    await lookForNew()
    const ids = [...new Set([...own, ...followed.ids()])]
    const check = async (id: bigint) => {
      // A rule that cannot be loaded must not stop the round.
      const entry = await load(id).catch(() => null)
      // Each owner chose how often to check, through how long a reading stays valid.
      const due = entry && isDue(await secondsSinceCheck(id), Number(entry.feed.rule.max_age))
      return due ? entry : null
    }
    const found: (Entry | null)[] = []
    for (let i = 0; i < ids.length; i += atOnce)
      found.push(...(await Promise.all(ids.slice(i, i + atOnce).map(check))))
    return found.filter((entry) => entry !== null)
  }

  /** All or nothing: a composite oracle shows its values as they were at one moment. */
  async function publishNow(ids: bigint[]) {
    // A round can publish a new feed while the request for it waits. That is its answer.
    const done = ids.map(justPublished).filter((published) => published !== undefined)
    if (done.length === ids.length) return done
    await fund(address)
    const entries = await Promise.all(ids.map(load))
    const mine = entries.filter((entry) => entry !== null)
    if (mine.length < ids.length)
      throw Error('This oracle is not published by the DataRelay service.')
    if ((await secondsSinceCheck(ids[0])) < pauseBetween)
      throw Error('This oracle was updated less than a minute ago. Try again shortly.')
    return publish(await Promise.all(mine.map(prepare)))
  }
  /** The same request always gets the same name, so a public oracle is created only once. */
  async function publicName(origin: Origin, maxAge: number, change: number | null) {
    const { category, source, unit } = definition(origin)
    const text = [category, source, unit, maxAge, change].join('\n')
    return 'p' + toHex(await digest(text)).slice(0, 30)
  }
  /**
   * Create oracles that this service owns, for a visitor without an account. Nothing is
   * registered for a page that cannot be read now. A group is created whole; a single
   * oracle that already exists is reused.
   */
  async function create({ origins, minutes, change, group }: Wanted): Promise<Created> {
    await fund(address)
    const readings = await Promise.all(origins.map(readOrigin)).catch((error) => {
      // Network errors can name hosts. Only our own refusals are passed on.
      throw error instanceof Refusal
        ? error
        : new Refusal('Could not read the source.', 'unreachable')
    })
    const maxAge = maxAgeSeconds(minutes)
    const rules = await Promise.all(
      origins.map((origin, i) =>
        buildRule(origin, address, parserSha, limitsFor(origin, readings[i].value, change), maxAge),
      ),
    )
    const client = await registry()
    const ids: bigint[] = []
    const isNew: boolean[] = []
    let groupId: bigint | undefined
    if (group) {
      const name = symbolOf(group, 'composite')
      groupId = (await send(client.create_group({ owner: address, name, rules }))).result
      ids.push(...(await client.get_group({ id: groupId })).result.feeds)
      isNew.push(...ids.map(() => true))
    } else {
      const missing: { i: number; name: string }[] = []
      for (const [i, origin] of origins.entries()) {
        const name = await publicName(origin, maxAge, change)
        const { result: known } = await client.feed_id({ owner: address, name })
        isNew[i] = known == null
        if (known == null) missing.push({ i, name })
        else ids[i] = known
      }
      if (missing.length) {
        const specs = missing.map(({ i, name }) => ({ name, rule: rules[i] }))
        const { result } = await send(client.install_feeds({ owner: address, specs }))
        missing.forEach(({ i }, k) => (ids[i] = result[k]))
      }
    }
    // They are followed from now on, without waiting for the next look at the registry.
    followed.looked(0n, ids)
    const first = { seq: 0n, version: 1 }
    const items = origins.flatMap((origin, i): Prepared[] => {
      if (!isNew[i]) return []
      const entry = { id: ids[i], origin, feed: first as ChainFeed }
      return [
        { entry, reading: readings[i], next: nextReading(ids[i], first, origin, readings[i]) },
      ]
    })
    const published = items.length ? await publish(items) : []
    const feeds = await Promise.all(
      origins.map(async (_, i) => {
        const base = { id: String(ids[i]), ruleHash: toHex(rules[i].rule_hash), reused: !isNew[i] }
        const mine = published[items.findIndex((item) => item.entry.id === ids[i])]
        if (isNew[i] && mine) return { ...base, ...mine }
        // An oracle that already existed keeps its own readings. Show the value read now.
        const { result: feed } = await client.get_feed({ id: ids[i] })
        return {
          ...base,
          reading: readings[i],
          version: feed.version,
          seq: String(feed.seq),
          tx: '',
        }
      }),
    )
    return { owner: address, group: groupId === undefined ? undefined : String(groupId), feeds }
  }
  async function round() {
    await fund(address)
    // Looking and reading take most of a round. Only what the key signs waits for its turn.
    const due = await dueFeeds(await inTurn(installOwnFeeds))
    const results = await Promise.allSettled(due.map(prepare))
    const ready: Prepared[] = []
    const failed: Record<Failure, string[]> = { changed: [], blocked: [], unreachable: [] }
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') ready.push(result.value)
      else failed[failureOf(result.reason)].push(String(due[i].id))
    })
    return { ...(await inTurn(() => publishAll(ready))), ...failed }
  }
  async function publishAll(ready: Prepared[]) {
    const published: string[] = []
    const refused: string[] = []
    const numbers = (items: Prepared[]) => items.map((item) => String(item.entry.id))
    for (let i = 0; i < ready.length; i += batchSize) {
      const batch = ready.slice(i, i + batchSize)
      try {
        await publish(batch)
        published.push(...numbers(batch))
      } catch {
        // The batch is atomic. Publish one by one to leave out only the refused reading.
        for (const item of batch)
          await publish([item]).then(
            () => published.push(...numbers([item])),
            () => refused.push(...numbers([item])),
          )
      }
    }
    return { published, refused }
  }

  return {
    address,
    /** Read the source of one feed now. Callers choose the feed, never the value. */
    publishNow: (id: bigint) => inTurn(async () => (await publishNow([id]))[0]),
    /** Read every member of a composite oracle and publish them in one transaction. */
    publishGroupNow: (id: bigint) =>
      inTurn(async () => {
        const { result: group } = await (await registry()).get_group({ id })
        return publishNow(group.feeds)
      }),
    /** Create public oracles for a visitor. The service owns them and keeps them updated. */
    create: (wanted: Wanted) => inTurn(() => create(wanted)),
    /** Update every feed that is due. One broken source never stops the others. */
    tick: round,
  }
}
export type Service = ReturnType<typeof createService>
