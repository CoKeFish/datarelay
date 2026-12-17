// Publishes the reviewed sources with the key of the DataRelay service.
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
import { limitsFor, minimumMaxAge, rulePreimage } from '../src/rule'
import { keys, type Key, type Reading } from '../src/sources'
import { extract } from './extract'

const batchSize = 8
/** Newest feeds of other owners looked at in each round. It bounds the work they cause. */
const scannedFeeds = 40
/** A scheduled round skips feeds checked more recently than this, in seconds. */
const dueAfter = 20 * 60
/** A single feed cannot be published again before this many seconds. */
const pauseBetween = 60

type Entry = { id: bigint; key: Key; feed: ChainFeed }
type Prepared = { entry: Entry; reading: Reading; next: Observation }
const now = () => Math.floor(Date.now() / 1000)

export function createService(secret: string, parserSha: string) {
  const signer = signerFor(Keypair.fromSecret(secret))
  const address = signer.publicKey
  let connection: Promise<Registry> | undefined
  function registry() {
    connection ??= connect<Registry>(registryId, signer)
    // A failed connection must not be remembered.
    connection.catch(() => (connection = undefined))
    return connection
  }

  /** Only rules made from the parser in this deployment. Others need their own publisher. */
  async function load(id: bigint): Promise<Entry | null> {
    const { result: feed } = await (await registry()).get_feed({ id })
    const key = keys.find((k) => k === feed.rule.category)
    if (!key || feed.rule.publisher !== address || feed.paused) return null
    const expected = toHex(await digest(rulePreimage({ key }, parserSha)))
    return expected === toHex(feed.rule.rule_hash) ? { id, key, feed } : null
  }
  async function secondsSinceCheck(id: bigint) {
    const { result } = await (await registry()).get_latest({ id })
    return result ? now() - Number(result.observed_at) : Infinity
  }
  async function prepare(entry: Entry): Promise<Prepared> {
    const { id, key, feed } = entry
    const reading = await extract(key)
    return { entry, reading, next: nextReading(id, feed, { key }, reading) }
  }
  async function publish(items: Prepared[]) {
    const readings = items.map((item) => item.next)
    await ledgerReaches(Math.max(...readings.map((r) => Number(r.observed_at))))
    return send((await registry()).publish_batch({ publisher: address, readings }))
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
  async function dueFeeds(own: bigint[]) {
    const { result: count } = await (await registry()).feed_count()
    const size = Math.min(scannedFeeds, Number(count))
    const newest = Array.from({ length: size }, (_, i) => count - BigInt(i))
    const ids = [...new Set([...own, ...newest])]
    const found = await Promise.all(
      ids.map(async (id) => {
        const entry = await load(id)
        return entry && (await secondsSinceCheck(id)) >= dueAfter ? entry : null
      }),
    )
    return found.filter((entry) => entry !== null)
  }

  return {
    address,
    /** Read the source of one feed now. Callers choose the feed, never the value. */
    async publishNow(id: bigint) {
      await fund(address)
      const entry = await load(id)
      if (!entry) throw Error('This oracle is not published by the DataRelay service.')
      if ((await secondsSinceCheck(id)) < pauseBetween)
        throw Error('This oracle was updated less than a minute ago. Try again shortly.')
      const item = await prepare(entry)
      const { hash: tx } = await publish([item])
      return {
        reading: item.reading,
        version: item.next.version,
        seq: String(item.next.seq),
        tx,
      }
    },
    /** Update every feed that is due. One broken source never stops the others. */
    async tick() {
      await fund(address)
      const due = await dueFeeds(await installOwnFeeds())
      const results = await Promise.allSettled(due.map(prepare))
      const ready = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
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
      return { published, refused, unreadable: due.length - ready.length }
    },
  }
}
export type Service = ReturnType<typeof createService>
