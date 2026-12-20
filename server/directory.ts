// The public list of every oracle in the registry. The chain is public, but reading it
// row by row is slow, so the server gathers it once and every visitor gets the same list.
import { connectReader, registryId, type ChainFeed, type Registry } from '../src/chain'
import type { Directory, Listed, Names } from '../src/directory'

/** The list is gathered again after this many seconds. */
const keepFor = 60
/** Oracles asked about at the same time, so gathering never floods the network node. */
const atOnce = 20
const now = () => Math.floor(Date.now() / 1000)

type Known = { feed: ChainFeed; value?: number; at?: number }
/** The network node can refuse a burst. One more try, a moment later, is usually enough. */
async function twice<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    await new Promise((done) => setTimeout(done, 1500))
    return work()
  }
}

export function createDirectory(
  connect: () => Promise<Registry> = () => connectReader(registryId),
  /** What the page calls the number of a rule source, when a reader of this server knows. */
  nameOf: (source: string) => string | undefined = () => undefined,
  /** What the agent of this server called that number when somebody chose it. */
  namesOf: (source: string) => Names | undefined = () => undefined,
) {
  let client: Promise<Registry> | undefined
  const feeds = new Map<number, Known>()
  const groups = new Map<number, { id: number; name: string }>()
  let groupsSeen = 0n
  let updated = 0
  let gathering: Promise<void> | undefined

  function registry() {
    client ??= connect()
    // A failed connection must not be remembered.
    client.catch(() => (client = undefined))
    return client
  }
  async function look(id: number): Promise<void> {
    const contract = await registry()
    const { result: feed } = await contract.get_feed({ id: BigInt(id) })
    const known = feeds.get(id)
    // The last reading only changes when the sequence does.
    if (known && known.feed.seq === feed.seq) return void feeds.set(id, { ...known, feed })
    const { result: last } = feed.seq
      ? await contract.get_history({ id: BigInt(id), seq: feed.seq })
      : { result: undefined }
    feeds.set(id, {
      feed,
      value: last ? Number(last.value) / 10 ** feed.rule.decimals : undefined,
      at: last ? Number(last.observed_at) : undefined,
    })
  }
  async function gather() {
    const contract = await registry()
    const { result: count } = await contract.feed_count()
    for (let first = 1; first <= Number(count); first += atOnce) {
      const size = Math.min(atOnce, Number(count) - first + 1)
      await Promise.all(Array.from({ length: size }, (_, i) => twice(() => look(first + i))))
    }
    // A group never changes after it is created.
    const { result: groupCount } = await contract.group_count()
    for (let id = groupsSeen + 1n; id <= groupCount; id++) {
      const { result: group } = await contract.get_group({ id })
      for (const feed of group.feeds)
        groups.set(Number(feed), { id: Number(id), name: String(group.name) })
      groupsSeen = id
    }
    updated = now()
  }
  function start() {
    gathering ??= gather().finally(() => (gathering = undefined))
    return gathering
  }

  return {
    /**
     * Every oracle, newest first. Only the first answer waits for the registry. After that
     * a list that is a minute old is given at once and renewed behind the answer, and the
     * page asks again when the one it got is old.
     */
    async list(): Promise<Directory> {
      if (!updated) await start()
      // When the registry cannot be read, an old list is better than none.
      else if (now() - updated > keepFor) void start().catch(() => {})
      const listed: Listed[] = [...feeds].map(([id, { feed, value, at }]) => ({
        id,
        owner: feed.owner,
        publisher: feed.rule.publisher,
        category: String(feed.rule.category),
        source: feed.rule.source,
        unit: String(feed.rule.unit),
        maxAge: Number(feed.rule.max_age),
        paused: feed.paused,
        seq: Number(feed.seq),
        value,
        at,
        group: groups.get(id),
        label: nameOf(feed.rule.source),
        names: namesOf(feed.rule.source),
      }))
      return { registry: registryId, updated, feeds: listed.sort((a, b) => b.id - a.id) }
    },
  }
}
