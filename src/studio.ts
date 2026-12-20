import type { ChainFeed, Observation } from './chain'
import { priceMarket, type Listed } from './directory'
import { decodeSource } from './recipe'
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
export type Source = { id: string; feed: ChainFeed; reading?: Observation; lastObservedAt?: bigint }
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
export function formatFixed(n: bigint, places: number, minPlaces = 0) {
  const digits = (n < 0n ? -n : n).toString().padStart(places + 1, '0')
  const decimal = places
    ? digits.slice(-places).replace(/0+$/, '').padEnd(Math.min(places, minPlaces), '0')
    : ''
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
// The largest absolute gap is the one that determines whether all references pass.
export function largestGap(sources: Source[], field: 'value' | 'observed_at' = 'value') {
  const primary = sources[0]?.reading
  if (!primary || sources.length < 2) return
  let largest = 0n
  for (const ref of sources.slice(1)) {
    if (!ref.reading || ref.feed.rule.decimals !== sources[0].feed.rule.decimals) return
    const delta = ref.reading[field] - primary[field]
    const distance = delta < 0n ? -delta : delta
    if (distance > largest) largest = distance
  }
  return largest
}

// A common quote currency does not imply a common asset. Only compare explicit
// market pairs and asset-qualified price fields. Unknown recipes need human review.
export function priceAsset(source: Source | Listed) {
  const rule = 'feed' in source ? source.feed.rule : source
  if (rule.category !== 'web') return
  const recipe = decodeSource(rule.source)
  if (recipe?.locator.kind !== 'json') return
  const path = recipe.locator.path
  const field = path.at(-1) ?? ''
  const pair = priceMarket(field, recipe.url)
  if (pair) return pair.base
  if (!/^(price|amount|last|close|rate|value)$/i.test(field)) return
  return /^\?(?:code|symbol|asset)=([a-z0-9]{2,12})$/i.exec(path.at(-2) ?? '')?.[1].toUpperCase()
}

/** Use the same checks for directory suggestions and an ID read directly from Stellar. */
export function referenceIssue(sources: Source[], candidate: Source | Listed) {
  const first = sources[0]
  const primary = first.feed.rule
  const rule = 'feed' in candidate ? candidate.feed.rule : candidate
  if (
    sources.some((item) => item.feed.rule.source === rule.source) ||
    primary.category !== rule.category ||
    primary.unit !== rule.unit ||
    ('decimals' in rule && primary.decimals !== rule.decimals)
  )
    return 'sources'
  const asset = priceAsset(first)
  const other = asset && priceAsset(candidate)
  if (other && other !== asset) return 'asset'
}

export function studioSearchKey(text: string) {
  return text.toLowerCase().replace(/[\s/_-]+/g, '')
}

export type NumericField = Exclude<keyof Draft, 'references' | 'publishers' | 'threshold'>
export function invalidFields(d: Draft, decimals: number) {
  const errors: Partial<Record<NumericField, 'precision' | 'order' | 'negative' | 'age' | 'skew'>> =
    {}
  const low = fixed(d.minimum, decimals),
    high = fixed(d.maximum, decimals),
    limit = fixed(d.tolerance, decimals)
  if (low === undefined) errors.minimum = 'precision'
  if (high === undefined) errors.maximum = 'precision'
  if (low !== undefined && high !== undefined && low > high)
    errors.minimum = errors.maximum = 'order'
  if (limit === undefined) errors.tolerance = 'precision'
  else if (limit < 0n) errors.tolerance = 'negative'
  if (!/^[1-9]\d{0,9}$/.test(d.age)) errors.age = 'age'
  if (
    !/^[0-9]{1,10}$/.test(d.skew) ||
    (d.references.length && !errors.age && BigInt(d.skew) > BigInt(d.age))
  )
    errors.skew = 'skew'
  return errors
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
  const errors = invalidFields(d, first.decimals)
  if (errors.minimum || errors.maximum || errors.tolerance) return 'limits'
  if (errors.age || errors.skew) return 'time'
  const minimum = fixed(d.minimum, first.decimals)!,
    maximum = fixed(d.maximum, first.decimals)!,
    tolerance = fixed(d.tolerance, first.decimals)!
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
export type ReadingIssue =
  | { id: string; kind: 'paused' | 'missing' | 'version' }
  | { id: string; kind: 'expired'; age: bigint; limit: bigint; excess: bigint; registry: boolean }

export function readingIssues(p: Policy, sources: Source[], now: number): ReadingIssue[] {
  const issues: ReadingIssue[] = []
  for (const { id, feed, reading, lastObservedAt } of sources) {
    if (feed.paused) {
      issues.push({ id, kind: 'paused' })
      continue
    }
    if (reading && reading.version !== feed.version) {
      issues.push({ id, kind: 'version' })
      continue
    }
    const registry = feed.rule.max_age <= p.max_age
    const limit = registry ? feed.rule.max_age : p.max_age
    const at = reading?.observed_at ?? lastObservedAt
    if (at !== undefined && BigInt(now) - at > limit) {
      const age = BigInt(now) - at
      issues.push({ id, kind: 'expired', age, limit, excess: age - limit, registry })
    } else if (!reading) {
      issues.push({ id, kind: 'missing' })
    }
  }
  return issues
}

export function obstruction(p: Policy, sources: Source[], now: number) {
  const first = sources[0]?.reading
  if (sources.length !== p.feeds.length) return 'unavailable'
  if (sources.some((s, i) => s.feed.version !== p.versions[i] || s.id !== String(p.feeds[i])))
    return 'changed'
  if (!first || readingIssues(p, sources, now).length) return 'unavailable'
  if (first.value < p.minimum || first.value > p.maximum) return 'range'
  const abs = (x: bigint) => (x < 0n ? -x : x)
  for (const s of sources) {
    const r = s.reading
    if (!r) return 'unavailable'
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
