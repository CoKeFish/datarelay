import { connect, connectReader, registryId, send, type Registry, type Observation } from './chain'
import { testAccount } from './testnet'
import {
  studioId,
  type Config,
  type Entry,
  type Round,
  type Snapshot,
  type Policy,
  type Source,
  type Candidate,
} from './studio'

type Method<T> = (input: Record<string, unknown>) => Promise<{
  result: T
  signAndSend: () => Promise<{ result: T; sendTransactionResponse?: { hash: string } }>
}>
type StudioClient = {
  config: Method<Config | undefined>
  round: Method<Round | undefined>
  history: Method<Entry[]>
  get_latest: Method<Observation | undefined>
  configure: Method<number>
  vote: Method<number>
}
let reader: Promise<Registry> | undefined
let studio: Promise<StudioClient> | undefined
function registry() {
  return (reader ??= connectReader<Registry>(registryId).catch((error) => {
    reader = undefined
    throw error
  }))
}
function client() {
  return (studio ??= connectReader<StudioClient>(studioId).catch((error) => {
    studio = undefined
    throw error
  }))
}
export async function loadSource(key: string): Promise<Source> {
  const r = await registry()
  const id = BigInt(key)
  const [feed, reading] = await Promise.all([r.get_feed({ id }), r.get_latest({ id })])
  const source: Source = { id: key, feed: feed.result, reading: reading.result }
  // The registry withholds expired readings. History may explain why, but must
  // never supply a value for a comparison, a vote or an accepted reading.
  const { seq, version, paused } = source.feed
  if (!source.reading && !paused && seq > 0n) {
    const last = await r
      .get_history({ id, seq })
      .then((entry) => entry.result)
      .catch(() => undefined)
    if (last && last.feed_id === id && last.seq === seq && last.version === version)
      source.lastObservedAt = last.observed_at
  }
  return source
}
export async function loadStudio(id: string, owner: string): Promise<Snapshot> {
  const args = { owner, id: BigInt(id) }
  const primary = loadSource(id)
  if (!owner) return { sources: [await primary], history: [], checked: Date.now() }
  const [first, c] = await Promise.all([primary, client()])
  const { result: config } = await c.config(args)
  if (!config) return { sources: [first], history: [], checked: Date.now() }
  const [other, round, history, verdict] = await Promise.all([
    Promise.all(config.policy.feeds.slice(1).map((i) => loadSource(String(i)))),
    c.round(args),
    c.history(args),
    c.get_latest({ ...args, revision: config.revision }),
  ])
  return {
    sources: [first, ...other],
    config,
    round: round.result,
    history: history.result,
    accepted: verdict.result,
    checked: Date.now(),
  }
}
export async function configurePolicy(owner: string, expected: number, policy: Policy) {
  const signer = await testAccount()
  if (signer.publicKey !== owner) throw Error('Owner changed')
  const c = await connect<StudioClient>(studioId, signer)
  return send(c.configure({ id: policy.feeds[0], owner, expected, policy }))
}
export async function signVote(owner: string, address: string, s: Snapshot) {
  const signer = await testAccount()
  if (!s.config || signer.publicKey !== address || !s.config.policy.publishers.includes(address))
    throw Error('Signer changed')
  const candidate: Candidate = {
    revision: s.config.revision,
    sequences: s.sources.map((item) => item.reading!.seq),
    value: s.sources[0].reading!.value,
  }
  const c = await connect<StudioClient>(studioId, signer)
  return send(c.vote({ owner, id: s.config.policy.feeds[0], publisher: address, candidate }))
}
