// Publishes, with the key of the DataRelay service, the sources that a rule says how to read.
import { randomUUID } from 'node:crypto'
import { Keypair, StrKey, type Operation, type Transaction, type xdr } from '@stellar/stellar-sdk'
import {
  buildRule,
  connect,
  digest,
  fund,
  holdDollars,
  ledgerReaches,
  nextReading,
  registryId,
  send,
  signerFor,
  toHex,
  type ChainFeed,
  type Observation,
  type Registry,
  rpcServer,
} from '../src/chain'
import { decodeSource, Refusal } from '../src/recipe'
import {
  confirmedValue,
  definition,
  limitsFor,
  maxAgeSeconds,
  toObservation,
  minimumMaxAge,
  rulePreimage,
  symbolOf,
  type Confirmed,
  type Origin,
} from '../src/rule'
import { keys, type Reading } from '../src/sources'
import type { Wanted } from './create'
import { createDeposits, type DepositStore } from './deposit'
import { readEscrow, trustlessWork, type EscrowApi } from './escrow'
import { xlmInDollars } from './reflector'
import { publicationOf } from './events'
import { publicationFees } from './fees'
import { failureOf, type Failure, type SourceReader, type NameStore } from './read'
import { createSchedule } from './schedule'
import { numbered } from '../src/undone'
import { note } from './log'
import { consentNeeded, deployWallet, sendSigned } from './wallet'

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
type Published = {
  reading: Reading
  version: number
  seq: string
  tx: string
  unchanged?: boolean
  observedAt?: number
}
type Check = { entry: Entry; previous: Observation | undefined }
/** What the service created for a visitor: public oracles that it owns and keeps updated. */
export type Created = {
  owner: string
  /** This service: it reads the sources and publishes, whoever the owner is. */
  publisher: string
  group?: string
  feeds: (Published & {
    id: string
    ruleHash: string
    reused: boolean
    /** It already existed and took the reading of this request. */
    renewed?: boolean
    confirmed?: Confirmed | null
  })[]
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

/** What a service needs to take deposits: its key at Trustless Work and a place to remember them. */
export type DepositSetup = { api: EscrowApi; store: DepositStore }

export function createService(
  secret: string,
  parserSha: string,
  readOrigin: SourceReader['readOrigin'],
  depositSetup?: DepositSetup,
  /** Where the transaction of the last publication of each feed is kept between starts. */
  lastPublications?: NameStore,
) {
  const keypair = Keypair.fromSecret(secret)
  const signer = signerFor(keypair)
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
  const schedule = createSchedule()
  async function lastReading(entry: Entry): Promise<Check> {
    const { result } = await (await registry()).get_latest({ id: entry.id })
    return { entry, previous: result }
  }
  async function prepare(
    { entry, previous }: Check,
    scheduled: boolean,
  ): Promise<Prepared | { skipped: Published }> {
    const { id, origin, feed } = entry
    const reading = await readOrigin(origin)
    const next = nextReading(id, feed, origin, reading)
    if (previous && !schedule.shouldSend(previous, next, Number(feed.rule.max_age), scheduled)) {
      return {
        skipped: {
          reading,
          version: previous.version,
          seq: String(previous.seq),
          tx: '',
          unchanged: true,
          observedAt: Number(previous.observed_at) * 1000,
        },
      }
    }
    return { entry, reading, next }
  }
  const fees = publicationFees()
  /**
   * The transaction that carried the last reading of each feed this service published. A
   * visitor who asks for an oracle that already exists is shown it, so the reading the
   * registry gives out comes with the transaction that put it there.
   */
  const lastTx = new Map(Object.entries(lastPublications?.load() ?? {}))
  async function publish(items: Prepared[]): Promise<Published[]> {
    const readings = items.map((item) => item.next)
    await ledgerReaches(Math.max(...readings.map((r) => Number(r.observed_at))))
    const { hash: tx, fee } = await send(
      (await registry()).publish_batch({ publisher: address, readings }),
    )
    fees.record(fee, readings.length)
    for (const { entry } of items) lastTx.set(String(entry.id), tx)
    void lastPublications?.save(Object.fromEntries(lastTx))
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

  /** Send a registration. Someone else can take its number first, and that is written down. */
  const register = <T>(call: () => Parameters<typeof send<T>>[0]) =>
    numbered(
      () => send(call()),
      (lost) => note('register, sent again', lost),
    )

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
    return (await register(() => client.install_feeds({ owner: address, specs }))).result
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
    schedule.retain(ids)
    const check = async (id: bigint) => {
      // A rule that cannot be loaded must not stop the round.
      const entry = await load(id).catch(() => null)
      if (!entry) return null
      const check = await lastReading(entry).catch(() => null)
      return check && schedule.due(id, check.previous, Number(entry.feed.rule.max_age), now())
        ? check
        : null
    }
    const found: (Check | null)[] = []
    for (let i = 0; i < ids.length; i += atOnce)
      found.push(...(await Promise.all(ids.slice(i, i + atOnce).map(check))))
    return found.filter((entry) => entry !== null)
  }

  /** Keep input order and publish all due members together in one transaction. */
  async function publishNow(ids: bigint[]) {
    // A round can publish a new feed while the request for it waits. That is its answer.
    const done = ids.map(justPublished).filter((published) => published !== undefined)
    if (done.length === ids.length) return done
    await fund(address)
    const entries = await Promise.all(ids.map(load))
    const mine = entries.filter((entry) => entry !== null)
    if (mine.length < ids.length)
      throw Error('This oracle is not published by the DataRelay service.')
    const checks = await Promise.all(mine.map(lastReading))
    if (
      checks.some(({ previous }) => previous && now() - Number(previous.observed_at) < pauseBetween)
    )
      throw Error('This oracle was updated less than a minute ago. Try again shortly.')
    const prepared = await Promise.all(checks.map((check) => prepare(check, false)))
    const ready = prepared.filter((item) => 'next' in item)
    const sent = ready.length ? await publish(ready) : []
    let index = 0
    return prepared.map((item) => ('skipped' in item ? item.skipped : sent[index++]))
  }
  /** The same request always gets the same name, so a public oracle is created only once. */
  async function publicName(origin: Origin, maxAge: number, change: number | null) {
    const { category, source, unit } = definition(origin)
    const text = [category, source, unit, maxAge, change].join('\n')
    return 'p' + toHex(await digest(text)).slice(0, 30)
  }
  type Plan = {
    origins: Origin[]
    readings: Reading[]
    rules: Awaited<ReturnType<typeof buildRule>>[]
    ids: bigint[]
    isNew: boolean[]
    /** Oracles that do not exist yet, with the name each will get. */
    missing: { i: number; name: string }[]
    groupName?: string
  }
  /**
   * What a request needs: the readings of now, the rules, and which oracles exist already
   * under that owner. Nothing is registered for a page that cannot be read now.
   */
  async function plan(owner: string, { origins, minutes, change, group }: Wanted): Promise<Plan> {
    const readings = await Promise.all(origins.map((origin) => readOrigin(origin))).catch(
      (error) => {
        // Network errors can name hosts. Only our own refusals are passed on.
        throw error instanceof Refusal
          ? error
          : new Refusal('Could not read the source.', 'unreachable')
      },
    )
    const maxAge = maxAgeSeconds(minutes)
    const rules = await Promise.all(
      origins.map((origin, i) =>
        buildRule(origin, address, parserSha, limitsFor(origin, readings[i].value, change), maxAge),
      ),
    )
    const base = { origins, readings, rules, ids: [] as bigint[], missing: [] as Plan['missing'] }
    // A group is always created whole.
    if (group)
      return { ...base, isNew: origins.map(() => true), groupName: symbolOf(group, 'composite') }
    const client = await registry()
    const isNew: boolean[] = []
    for (const [i, origin] of origins.entries()) {
      let name = await publicName(origin, maxAge, change)
      let { result: known } = await client.feed_id({ owner, name })
      // Older installations silently made a rounded-zero percentage unlimited.
      // Keep their IDs intact, but give a protected request a separate, stable ID.
      if (known != null && origin.key === 'web' && change !== null) {
        const { result: existing } = await client.get_feed({ id: known })
        if (existing.rule.max_delta === limitsFor(origin, 0, null).maxDelta) {
          name = 'v' + name.slice(1)
          known = (await client.feed_id({ owner, name })).result
        }
      }
      isNew[i] = known == null
      if (known == null) base.missing.push({ i, name })
      else base.ids[i] = known
    }
    return { ...base, isNew }
  }
  /**
   * Give oracles that already exist the reading that a visitor just asked for, so a request
   * always ends in a publication. One updated less than a minute ago keeps that reading, and
   * one that refuses the new value keeps its last. With `inForce`, whoever asks only needs a
   * reading to use, so nothing is published while the last one still says the same.
   */
  async function renew(asked: { id: bigint; reading: Reading }[], inForce = false) {
    const waiting = asked.filter(({ id }) => !justPublished(id))
    const entries = await Promise.all(waiting.map(({ id }) => load(id)))
    const ready = await Promise.all(
      waiting.map(async ({ id, reading }, i): Promise<Prepared[]> => {
        const entry = entries[i]
        if (!entry) return []
        const next = nextReading(id, entry.feed, entry.origin, reading)
        if (inForce) {
          const { previous } = await lastReading(entry)
          const { max_age } = entry.feed.rule
          if (!schedule.shouldSend(previous, next, Number(max_age), false)) return []
        }
        return [{ entry, reading, next }]
      }),
    )
    await publishAll(ready.flat())
  }
  /** Publish the first reading of the new oracles and say what each one is now. */
  async function finish(
    made: Plan,
    owner: string,
    groupId?: bigint,
    inForce?: boolean,
  ): Promise<Created> {
    const { origins, readings, rules, ids, isNew } = made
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
    // Without a new reading the oracle still shows its last one, so a failure is only noted.
    const known = ids.flatMap((id, i) => (isNew[i] ? [] : [{ id, reading: readings[i] }]))
    // A reading that another request sent less than a minute ago is shown, not claimed.
    const recent = new Set(known.filter(({ id }) => justPublished(id)).map(({ id }) => id))
    await renew(known, inForce).catch((error) => note('renew', error))
    const client = await registry()
    const feeds = await Promise.all(
      origins.map(async (_, i) => {
        const base = { id: String(ids[i]), ruleHash: toHex(rules[i].rule_hash), reused: !isNew[i] }
        const mine = published[items.findIndex((item) => item.entry.id === ids[i])]
        if (isNew[i] && mine) return { ...base, ...mine }
        const { result: feed } = await client.get_feed({ id: ids[i] })
        const renewed = justPublished(ids[i])
        if (renewed) {
          const { decimals, rule_hash } = feed.rule
          const confirmed = confirmedValue(toObservation(renewed.reading, decimals), decimals)
          const observedAt = renewed.reading.time
          const ruleHash = toHex(rule_hash)
          const mine = recent.has(ids[i]) ? {} : { renewed: true }
          return { ...base, ...renewed, ruleHash, ...mine, confirmed, observedAt }
        }
        // Only get_latest tells us what a consumer can use. History may be stale or paused.
        const { result: last } = await client.get_latest({ id: ids[i] })
        // The transaction of that reading: remembered when this service published it, or
        // found in the events of the registry while a node still keeps them.
        const remembered =
          last &&
          (lastTx.get(String(ids[i])) ??
            (await publicationOf(rpcServer, registryId, ids[i], BigInt(last.seq)).catch(
              () => undefined,
            )))
        return {
          ...base,
          ruleHash: toHex(feed.rule.rule_hash),
          reading: readings[i],
          confirmed: last ? confirmedValue(last, feed.rule.decimals) : null,
          observedAt: last ? Number(last.observed_at) * 1000 : 0,
          version: last?.version ?? feed.version,
          seq: String(last?.seq ?? feed.seq),
          tx: remembered ?? '',
        }
      }),
    )
    const group = groupId === undefined ? undefined : String(groupId)
    return { owner, publisher: address, group, feeds }
  }
  /**
   * Create oracles that this service owns, for a visitor without an account. A group is
   * created whole; a single oracle that already exists is reused and gets a new reading.
   */
  async function create(wanted: Wanted): Promise<Created> {
    await fund(address)
    const made = await plan(address, wanted)
    const client = await registry()
    let groupId: bigint | undefined
    if (made.groupName) {
      const group = { owner: address, name: made.groupName, rules: made.rules }
      groupId = (await register(() => client.create_group(group))).result
      made.ids = (await client.get_group({ id: groupId })).result.feeds
    } else if (made.missing.length) {
      const specs = made.missing.map(({ i, name }) => ({ name, rule: made.rules[i] }))
      const { result } = await register(() => client.install_feeds({ owner: address, specs }))
      made.missing.forEach(({ i }, k) => (made.ids[i] = result[k]))
    }
    return finish(made, address, groupId, wanted.inForce)
  }

  /** What a wallet was asked to sign, until it answers or a few minutes pass. */
  type Asked = { at: number; wallet: string; func: xdr.HostFunction; asked: string[]; made: Plan }
  const asking = new Map<string, Asked>()
  const answerWithin = 5 * 60_000
  /**
   * First half of creating oracles that a passkey wallet owns: read the sources, build the
   * call and say what the wallet must sign. The wallet is the owner. This service stays
   * the publisher and pays the fee.
   */
  async function prepareOwned(wallet: string, wanted: Wanted) {
    if (!StrKey.isValidContract(wallet)) throw Error('Sign in with a passkey wallet first.')
    await fund(address)
    const made = await plan(wallet, wanted)
    // Everything asked for already exists under this wallet: nothing to sign.
    if (!made.groupName && !made.missing.length) return { created: await finish(made, wallet) }
    const client = await registry()
    const specs = made.missing.map(({ i, name }) => ({ name, rule: made.rules[i] }))
    const call = made.groupName
      ? await client.create_group({ owner: wallet, name: made.groupName, rules: made.rules })
      : await client.install_feeds({ owner: wallet, specs })
    const { built } = call as unknown as { built: Transaction }
    const op = built.operations[0] as Operation.InvokeHostFunction
    const asked = consentNeeded(op.auth ?? [], wallet)
    const token = randomUUID()
    for (const [key, job] of asking) if (Date.now() - job.at > answerWithin) asking.delete(key)
    asking.set(token, { at: Date.now(), wallet, func: op.func, asked, made })
    return { token, auth: asked }
  }
  /** Second half: send what the wallet signed, then publish the first readings. */
  async function submitOwned(token: string, signed: string[]): Promise<Created> {
    const job = asking.get(token)
    asking.delete(token)
    if (!job || Date.now() - job.at > answerWithin)
      throw Error('This request expired. Review the data and try again.')
    const { made, wallet } = job
    const { result } = await sendSigned(keypair, job.func, job.asked, signed, wallet)
    let groupId: bigint | undefined
    if (made.groupName) {
      groupId = BigInt(result as bigint)
      made.ids = (await (await registry()).get_group({ id: groupId })).result.feeds
    } else {
      const created = result as bigint[]
      made.missing.forEach(({ i }, k) => (made.ids[i] = BigInt(created[k])))
    }
    return finish(made, wallet, groupId)
  }

  /**
   * Why each source could not be read the last time. A broken page fails again in every
   * round, so only a new reason is written down.
   */
  const unread = new Map<string, string>()
  function noteOnce(id: string, error: unknown) {
    const why = String(error)
    if (unread.get(id) === why) return
    unread.set(id, why)
    note('read', error, { oracle: id, reason: failureOf(error) })
  }
  async function round() {
    await fund(address)
    // Looking and reading take most of a round. Only what the key signs waits for its turn.
    const due = await dueFeeds(await inTurn(installOwnFeeds))
    const results = await Promise.allSettled(due.map((check) => prepare(check, true)))
    const unchanged: string[] = []
    const ready: Prepared[] = []
    const failed: Record<Failure, string[]> = {
      changed: [],
      blocked: [],
      unreachable: [],
      disagreement: [],
    }
    results.forEach((result, i) => {
      const id = String(due[i].entry.id)
      if (result.status === 'rejected') {
        failed[failureOf(result.reason)].push(id)
        noteOnce(id, result.reason)
        return
      }
      unread.delete(id)
      if ('skipped' in result.value) unchanged.push(id)
      else ready.push(result.value)
    })
    const done = { ...(await inTurn(() => publishAll(ready))), unchanged, ...failed }
    // New readings can complete a part of a deposit. A failure there never hides the round.
    const paid = await deposits?.settle().catch((error) => note('deposits', error))
    return paid ? { ...done, deposits: paid } : done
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
            (error) => {
              refused.push(...numbers([item]))
              note('publish', error, { oracle: String(item.entry.id) })
            },
          )
      }
    }
    return { published, refused }
  }

  /** The service is paid in test USDC, so its account must be able to hold it. Asked once. */
  let holds: Promise<void> | undefined
  function holdsDollars() {
    holds ??= holdDollars(signer)
    holds.catch(() => (holds = undefined))
    return holds
  }
  const deposits =
    depositSetup &&
    createDeposits({
      escrows: trustlessWork(depositSetup.api),
      store: depositSetup.store,
      address,
      sign({ tx }) {
        tx.sign(keypair)
        return tx.toXDR()
      },
      inTurn: (work) => inTurn(async () => (await holdsDollars(), work())),
      async feed(id) {
        const client = await registry()
        const { result: feed } = await client.get_feed({ id: BigInt(id) })
        // The registry answers with an error for a number it never gave out.
        if (!feed?.rule) throw Error('Unknown oracle.')
        const { publisher, max_age } = feed.rule
        return { publisher, maxAge: Number(max_age), seq: Number(feed.seq) }
      },
      price: xlmInDollars,
      fee: fees.estimate,
      read: readEscrow,
    })

  return {
    address,
    fee: fees.estimate,
    /** Deposits that pay for updates, when this server has a key at Trustless Work. */
    deposits,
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
    /** Pay for the creation of a passkey wallet. */
    deployWallet: (signed: string) => inTurn(() => deployWallet(keypair, signed)),
    /** Oracles that a passkey wallet owns: what it must sign, and then the creation itself. */
    prepareOwned: (wallet: string, wanted: Wanted) => prepareOwned(wallet, wanted),
    submitOwned: (token: string, signed: string[]) => inTurn(() => submitOwned(token, signed)),
    /** Update every feed that is due. One broken source never stops the others. */
    tick: round,
  }
}
export type Service = ReturnType<typeof createService>
