import type { ChainFeed, Observation } from './chain'
import type { Listed } from './directory'
import { StrKey } from '@stellar/stellar-sdk'
import proof from '../contracts/deployments/studio.json'

export const studioId = proof.contract
/**
 * What Studio opens with: two sources that check each other. The service keeps both updated,
 * so it stays accepted on its own. A signed example lasts only until its next reading.
 */
export const example = proof.live.example
/** The transactions behind its history, oldest first. */
export const evidence = proof.live.transactions
export type Policy = {
  feeds: bigint[]
  versions: number[]
  minimum: bigint
  maximum: bigint
  tolerance: bigint
  max_age: bigint
  skew: bigint
  threshold: number
  publishers: string[]
}
export type Config = { revision: number; policy: Policy }
export type Candidate = { revision: number; sequences: bigint[]; value: bigint }
export type Round = { candidate: Candidate; voters: string[] }
export type Entry = {
  revision: number
  time: bigint
  signer: string
  seq: bigint
  votes: number
  threshold: number
}
export type Source = { id: string; feed: ChainFeed; reading?: Observation }
export type Snapshot = {
  sources: Source[]
  config?: Config
  round?: Round
  history: Entry[]
  accepted?: Observation
  checked: number
}
export type Draft = {
  references: string[]
  minimum: string
  maximum: string
  tolerance: string
  age: string
  skew: string
  publishers: string[]
  threshold: number
}
export const isAccount = (s: string) => StrKey.isValidEd25519PublicKey(s)
export const validId = (s: string) => /^[1-9]\d{0,14}$/.test(s)
export function formatFixed(n: bigint, places: number) {
  const digits = (n < 0n ? -n : n).toString().padStart(places + 1, '0')
  const decimal = places ? digits.slice(-places).replace(/0+$/, '') : ''
  return (
    (n < 0n ? '-' : '') +
    (places ? digits.slice(0, -places) : digits) +
    (decimal ? '.' + decimal : '')
  )
}
export function fixed(raw: string, places: number) {
  const match = /^(-?)(\d+)(?:[.,](\d+))?$/.exec(raw.trim())
  if (!match || raw.length > 64) return
  const fraction = (match[3] ?? '').replace(/0+$/, '')
  if (fraction.length > places) return
  const n = BigInt(match[1] + match[2] + fraction.padEnd(places, '0'))
  if (n >= -(2n ** 127n) && n < 2n ** 127n) return n
}
export function toListed({ feed, reading, id }: Source): Listed {
  const { rule } = feed
  return {
    id: Number(id),
    owner: feed.owner,
    publisher: rule.publisher,
    category: rule.category,
    source: rule.source,
    unit: rule.unit,
    maxAge: Number(rule.max_age),
    paused: feed.paused,
    seq: Number(feed.seq),
    at: reading ? Number(reading.observed_at) : undefined,
    value: reading ? Number(reading.value) / 10 ** rule.decimals : undefined,
  }
}
export function draftOf(snapshot: Snapshot): Draft {
  const p = snapshot.config?.policy
  const r = snapshot.sources[0].feed.rule
  const age = p?.max_age ?? r.max_age
  return {
    references: p?.feeds.slice(1).map(String) ?? [],
    minimum: formatFixed(p?.minimum ?? r.min, r.decimals),
    maximum: formatFixed(p?.maximum ?? r.max, r.decimals),
    tolerance: formatFixed(p?.tolerance ?? 0n, r.decimals),
    age: String(age),
    skew: String(p?.skew ?? (age < 3600n ? age : 3600n)),
    publishers: p?.publishers ?? [],
    threshold: p?.threshold ?? 0,
  }
}
export function buildPolicy(
  d: Draft,
  sources: Source[],
): Policy | 'sources' | 'limits' | 'time' | 'votes' {
  const first = sources[0].feed.rule
  const ids = [sources[0].id, ...d.references]
  if (
    ids.length > 3 ||
    ids.length !== sources.length ||
    sources.some(
      ({ id, feed }, i) =>
        id !== ids[i] ||
        feed.rule.category !== first.category ||
        feed.rule.decimals !== first.decimals ||
        feed.rule.unit !== first.unit,
    ) ||
    new Set(sources.map((s) => s.feed.rule.source)).size !== ids.length
  )
    return 'sources'
  const minimum = fixed(d.minimum, first.decimals),
    maximum = fixed(d.maximum, first.decimals),
    tolerance = fixed(d.tolerance, first.decimals)
  if (
    minimum === undefined ||
    maximum === undefined ||
    minimum > maximum ||
    tolerance === undefined ||
    tolerance < 0n
  )
    return 'limits'
  if (
    !/^[1-9]\d{0,9}$/.test(d.age) ||
    !/^[0-9]{1,10}$/.test(d.skew) ||
    (ids.length > 1 && BigInt(d.skew) > BigInt(d.age))
  )
    return 'time'
  const { publishers, threshold } = d,
    n = publishers.length
  if (
    n > 7 ||
    !Number.isInteger(threshold) ||
    threshold > n ||
    threshold < 0 ||
    (n > 0 && (threshold < 2 || threshold <= n / 2)) ||
    new Set(publishers).size !== n ||
    !publishers.every(isAccount)
  )
    return 'votes'
  return {
    feeds: ids.map(BigInt),
    versions: sources.map((s) => s.feed.version),
    minimum,
    maximum,
    tolerance,
    max_age: BigInt(d.age),
    skew: BigInt(d.skew) > BigInt(d.age) ? BigInt(d.age) : BigInt(d.skew),
    publishers,
    threshold,
  }
}
export function obstruction(p: Policy, sources: Source[], now: number) {
  const first = sources[0]?.reading
  if (sources.length !== p.feeds.length) return 'unavailable'
  if (sources.some((s, i) => s.feed.version !== p.versions[i] || s.id !== String(p.feeds[i])))
    return 'changed'
  if (!first) return 'unavailable'
  if (first.value < p.minimum || first.value > p.maximum) return 'range'
  const abs = (x: bigint) => (x < 0n ? -x : x)
  for (const [i, s] of sources.entries()) {
    const r = s.reading
    if (
      !r ||
      s.feed.paused ||
      r.version !== p.versions[i] ||
      BigInt(now) - r.observed_at > s.feed.rule.max_age ||
      BigInt(now) - r.observed_at > p.max_age
    )
      return 'unavailable'
    if (r.start_day !== first.start_day || r.end_day !== first.end_day) return 'period'
    if (abs(r.observed_at - first.observed_at) > p.skew) return 'skew'
    if (abs(r.value - first.value) > p.tolerance) return 'tolerance'
  }
}
export function currentVotes(s: Snapshot) {
  const c = s.round?.candidate
  if (
    !c ||
    c.revision !== s.config?.revision ||
    c.value !== s.sources[0].reading?.value ||
    c.sequences.length !== s.sources.length ||
    c.sequences.some((seq, i) => s.sources[i].reading?.seq !== seq)
  )
    return []
  return s.round?.voters ?? []
}
export function target(hash: string) {
  const params = new URLSearchParams(hash.split('?')[1])
  const id = params.get('feed') ?? '',
    owner = params.get('owner') ?? ''
  if (!validId(id)) return example
  return { id, owner: isAccount(owner) ? owner : '' }
}
export const studioHash = (id: string, owner = '') =>
  '#studio?feed=' + id + (owner ? '&owner=' + owner : '')
