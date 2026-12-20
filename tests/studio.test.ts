import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  buildPolicy,
  currentVotes,
  draftOf,
  example,
  fixed,
  formatFixed,
  invalidFields,
  largestGap,
  priceAsset,
  readingIssues,
  referenceIssue,
  studioSearchKey,
  toListed,
  obstruction,
  studioHash,
  target,
  type Source,
  type Snapshot,
} from '../src/studio'
import { policy } from '../contracts/deployments/studio.json'

function source(id: string, value = 6230n): Source {
  return {
    id,
    feed: {
      owner: example.owner,
      seq: 1n,
      version: 1,
      paused: false,
      rule: {
        source: 'carrier' + id,
        publisher: example.owner,
        category: 'container',
        unit: 'percent',
        decimals: 2,
        rule_hash: new Uint8Array(32),
        min: 0n,
        max: 10000n,
        max_age: 3600n,
        max_delta: 0n,
      },
    },
    reading: {
      value,
      feed_id: BigInt(id),
      seq: 1n,
      version: 1,
      evidence: new Uint8Array(32),
      observed_at: 10000n,
      start_day: 12,
      end_day: 18,
    },
  }
}
const snapshot: Snapshot = { sources: [source('208')], history: [], checked: 10000000 }
const draft = draftOf(snapshot)
const multi = { ...draft, references: ['210'], tolerance: '0.5', skew: '20' }
const pair = [source('208'), source('210', 6280n)]
const settings = buildPolicy(multi, pair)
assert(typeof settings !== 'string')

test('Studio compares the primary with every reference at registry precision', () => {
  const first = source('227', 117375n)
  const other = source('228', 117445n)
  const extra = source('229', 117300n)
  const rows = [first, other, extra]
  rows.forEach((s) => (s.feed.rule.decimals = 6))
  assert.equal(formatFixed(largestGap([first, other])!, 6, 6), '0.000070')
  assert.equal(largestGap(rows), 75n)
  extra.reading!.observed_at -= 19n
  assert.equal(largestGap(rows, 'observed_at'), 19n)
  assert.equal(largestGap([first]), undefined)
  extra.reading = undefined
  assert.equal(largestGap(rows), undefined)
})

test('An invalid field needs correction but a valid rule may reject the latest reading', () => {
  const tight = { ...multi, tolerance: '0' }
  assert.deepEqual(invalidFields(tight, 2), {})
  const rule = buildPolicy(tight, pair)
  assert(typeof rule !== 'string')
  assert.equal(obstruction(rule, pair, 10000), 'tolerance')
  assert.deepEqual(invalidFields({ ...tight, age: '0' }, 2), { age: 'age' })
  assert.deepEqual(invalidFields({ ...tight, skew: '3601' }, 2), { skew: 'skew' })
  assert.deepEqual(invalidFields({ ...tight, tolerance: '-0,01' }, 2), { tolerance: 'negative' })
  assert.deepEqual(invalidFields({ ...tight, tolerance: '0,001' }, 2), { tolerance: 'precision' })
  assert.deepEqual(invalidFields({ ...tight, minimum: '101' }, 2), {
    minimum: 'order',
    maximum: 'order',
  })
})

test('Prices can name the base asset by market or JSON row even when all units are USD', () => {
  const price = source('227')
  const asset = (url: string) => {
    Object.assign(price.feed.rule, {
      category: 'web',
      unit: 'USD',
      source: url + '&decimal=.&divide=1',
    })
    return priceAsset(price)
  }
  assert.equal(
    asset('https://api.coinbase.com/v2/prices/XLM-USD/spot#kind=json&path=data&path=amount'),
    'XLM',
  )
  assert.equal(asset('https://www.bitstamp.net/api/v2/ticker/xlmusd/#kind=json&path=last'), 'XLM')
  assert.equal(
    asset(
      'https://api.stellar.expert/explorer/public/asset/?limit=30&order=desc&sort=rating#kind=json&path=_embedded&path=records&path=%3Fcode%3DUSDC&path=price',
    ),
    'USDC',
  )
  assert.equal(asset('https://example.org/#kind=json&path=price'), undefined)
})

test('Studio rejects mismatched price references in suggestions and by ID', () => {
  const market = (id: string, path: string) => {
    const item = source(id)
    Object.assign(item.feed.rule, {
      category: 'web',
      unit: 'USD',
      source: path + '&decimal=.&divide=1',
    })
    return item
  }
  const primary = market(
    '227',
    'https://api.coinbase.com/v2/prices/XLM-USD/spot#kind=json&path=data&path=amount',
  )
  const byCode = (code: string) =>
    market(
      '32',
      'https://api.stellar.expert/explorer/public/asset/#kind=json&path=records&path=%3Fcode%3D' +
        code +
        '&path=price',
    )
  for (const code of ['USDC', 'AQUA', 'XLM']) {
    const candidate = byCode(code)
    const expected = code === 'XLM' ? undefined : 'asset'
    assert.equal(referenceIssue([primary], toListed(candidate)), expected)
    assert.equal(referenceIssue([primary], candidate), expected)
  }
  assert.equal(referenceIssue([primary], toListed(primary)), 'sources')
  const other = byCode('XLM')
  other.feed.rule.decimals++
  assert.equal(referenceIssue([primary], other), 'sources')
  assert.equal(
    referenceIssue([primary], market('33', 'https://example.org/#kind=json&path=price')),
    undefined,
  )
})

test('Studio market searches ignore case, spaces and common separators', () => {
  for (const query of ['XLM/USD', 'xlm usd', 'XLM-USD', 'XLM / USD', 'xlm_usd'])
    assert.equal(studioSearchKey(query), 'xlmusd')
})

test('Studio input preserves signed fixed precision and rejects rounding or overflow', () => {
  for (const value of [0n, 1n, -1n, 90n, 6220n, 2n ** 127n - 1n, -(2n ** 127n)]) {
    assert.equal(fixed(formatFixed(value, 2), 2), value)
  }
  assert.equal(fixed('62,300', 2), 6230n)
  for (const bad of ['1e4', '62.301', '0.1.2', '', String(2n ** 127n)])
    assert.equal(fixed(bad, 2), undefined)
})
test('Studio deep links retain the policy owner and reject malformed identifiers', () => {
  assert.deepEqual(target(studioHash(example.id, example.owner)), example)
  assert.deepEqual(target('#studio?feed=-1'), example)
  assert.deepEqual(target('#studio?feed=21&owner=invalid'), { id: '21', owner: '' })
})
test('Drafts pin distinct, compatible registry rules and preserve exact tolerances', () => {
  assert.deepEqual(settings.feeds, [208n, 210n])
  assert.deepEqual(settings.versions, [1, 1])
  assert.equal(settings.tolerance, 50n)
  for (const changed of [
    { unit: 'usd' },
    { decimals: 3 },
    { source: 'carrier208' },
    { category: 'ltl' },
  ]) {
    const other = source('210')
    Object.assign(other.feed.rule, changed)
    assert.equal(buildPolicy(multi, [pair[0], other]), 'sources')
  }
  assert.equal(buildPolicy({ ...multi, age: '19' }, pair), 'time')
  assert.equal(buildPolicy({ ...multi, minimum: '101' }, pair), 'limits')
  assert.equal(buildPolicy({ ...multi, tolerance: '-1' }, pair), 'limits')
  assert.notEqual(buildPolicy({ ...draft, age: '10' }, snapshot.sources), 'time')
})
test('Publisher policy requires unique public accounts and a strict majority', () => {
  const { publishers } = policy
  for (const [keys, threshold] of [
    [publishers, 1],
    [publishers, 4],
    [[...publishers, example.owner], 2],
    [[publishers[0], publishers[0]], 2],
    [['bad', example.owner], 2],
  ] as const) {
    assert.equal(
      buildPolicy({ ...draft, publishers: [...keys], threshold }, snapshot.sources),
      'votes',
    )
  }
  assert.equal(
    typeof buildPolicy({ ...draft, publishers, threshold: 2 }, snapshot.sources),
    'object',
  )
})
test('Preview checks source freshness, range, periods and inclusive comparison boundaries', () => {
  assert.equal(obstruction(settings, pair, 10000), undefined)
  assert.equal(obstruction({ ...settings, maximum: 6229n }, pair, 10000), 'range')
  assert.equal(obstruction({ ...settings, max_age: 4000n }, pair, 13601), 'unavailable')
  assert.equal(obstruction({ ...settings, max_age: 30n }, pair, 10031), 'unavailable')
  assert.equal(obstruction({ ...settings, versions: [2, 1] }, pair, 10000), 'changed')
  const other = source('210', 6281n)
  assert.equal(obstruction(settings, [pair[0], other], 10000), 'tolerance')
  other.reading!.observed_at = 9979n
  assert.equal(obstruction(settings, [pair[0], other], 10000), 'skew')
  other.reading!.start_day = 13
  assert.equal(obstruction(settings, [pair[0], other], 10000), 'period')
  other.feed.paused = true
  assert.equal(obstruction(settings, [pair[0], other], 10000), 'unavailable')
})
test('Expiry names every late oracle and uses the tighter age limit, inclusive to the second', () => {
  const primary = source('208')
  const ref = source('210')
  ref.feed.rule.max_age = 25n
  const rule = { ...settings, max_age: 30n }
  const sources = [primary, ref]
  assert.deepEqual(readingIssues(rule, sources, 10025), [])
  assert.equal(obstruction(rule, sources, 10025), undefined)
  const late = { id: '210', kind: 'expired', age: 30n, limit: 25n, excess: 5n, registry: true }
  assert.deepEqual(readingIssues(rule, sources, 10030), [late])
  assert.equal(obstruction(rule, sources, 10030), 'unavailable')
  assert.deepEqual(readingIssues(rule, sources, 10031), [
    { id: '208', kind: 'expired', age: 31n, limit: 30n, excess: 1n, registry: false },
    { ...late, age: 31n, excess: 6n },
  ])
})

test('A historical timestamp can explain expiry without restoring a withheld reading', () => {
  const old = source('208')
  old.reading = undefined
  old.lastObservedAt = 10000n
  assert.deepEqual(readingIssues(settings, [old], 13601), [
    { id: '208', kind: 'expired', age: 3601n, limit: 3600n, excess: 1n, registry: true },
  ])
  assert.deepEqual(readingIssues(settings, [old], 10001), [{ id: '208', kind: 'missing' }])
  assert.equal(obstruction(settings, [old, pair[1]], 10001), 'unavailable')
  assert.equal(largestGap([old, pair[1]]), undefined)
  assert.equal(toListed(old).value, undefined)
})

test('Missing, paused and wrong-version readings are distinguished from expiry', () => {
  const missing = source('208')
  missing.reading = undefined
  const paused = source('210')
  paused.feed.paused = true
  const changed = source('211')
  changed.feed.version++
  assert.deepEqual(readingIssues(settings, [missing, paused, changed], 14000), [
    { id: '208', kind: 'missing' },
    { id: '210', kind: 'paused' },
    { id: '211', kind: 'version' },
  ])
})

test('A new reference sequence or policy revision hides votes even when prices match', () => {
  const voters = policy.publishers.slice(0, 2)
  const s: Snapshot = {
    ...snapshot,
    sources: pair,
    config: { revision: 1, policy: { ...settings, publishers: policy.publishers, threshold: 2 } },
    round: { voters, candidate: { revision: 1, value: 6230n, sequences: [1n, 1n] } },
  }
  assert.deepEqual(currentVotes(s), voters)
  const next = source('210', 6280n)
  next.reading!.seq = 2n
  assert.deepEqual(currentVotes({ ...s, sources: [pair[0], next] }), [])
  assert.deepEqual(currentVotes({ ...s, config: { ...s.config!, revision: 2 } }), [])
})
