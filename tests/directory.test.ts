import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createDirectory } from '../server/directory'
import type { Registry } from '../src/chain'
import { checkedEvery, describeListed, isFresh, type Listed } from '../src/directory'
import { encodeSource } from '../src/recipe'

const source = encodeSource({
  url: 'https://www.example.org/rates',
  locator: { kind: 'table', table: '', tableNth: 0, row: 'JPY', rowNth: 0, column: 2 },
  decimal: '.',
  divide: 1,
})
/** A registry with two oracles and one group, counting what is asked of it. */
function fakeRegistry() {
  const asked = { feed: 0, history: 0, group: 0 }
  const seq = [0n, 3n, 0n]
  const answer = <T>(result: T) => Promise.resolve({ result, signAndSend: () => Promise.reject() })
  const registry = {
    feed_count: () => answer(2n),
    group_count: () => answer(1n),
    get_feed: ({ id }: { id: bigint }) => {
      asked.feed++
      return answer({
        owner: 'GOWNER',
        seq: seq[Number(id)],
        version: 1,
        paused: false,
        rule: {
          source,
          publisher: 'GPUB',
          category: 'web',
          unit: 'JPY',
          decimals: 6,
          rule_hash: new Uint8Array(32),
          max_age: 10800n,
        },
      })
    },
    get_history: ({ seq: asks }: { seq: bigint }) => {
      asked.history++
      return answer({ value: 172650000n * asks, observed_at: 1000n })
    },
    get_group: () => {
      asked.group++
      return answer({ owner: 'GOWNER', name: 'Rates', feeds: [1n, 2n] })
    },
  } as unknown as Registry
  return { asked, seq, registry }
}

test('the directory lists every oracle with its last reading and its group', async () => {
  const { asked, seq, registry } = fakeRegistry()
  const directory = createDirectory(() => Promise.resolve(registry))
  const { feeds } = await directory.list()
  assert.deepEqual(
    feeds.map((f) => [f.id, f.seq, f.value, f.at, f.group?.name]),
    [
      // Newest first. An oracle without a reading has no value yet.
      [2, 0, undefined, undefined, 'Rates'],
      [1, 3, 517.95, 1000, 'Rates'],
    ],
  )
  assert.deepEqual(asked, { feed: 2, history: 1, group: 1 })
  // A second look asks for a reading only where the sequence moved.
  seq[2] = 1n
  await directory.list()
  assert.deepEqual(asked, { feed: 2, history: 1, group: 1 }, 'a fresh list is not gathered again')
})

test('a listed oracle says what it reads and whether its reading can still be used', () => {
  const item: Listed = {
    id: 7,
    owner: 'GOWNER',
    publisher: 'GPUB',
    category: 'web',
    source,
    unit: 'JPY',
    maxAge: 10800,
    paused: false,
    seq: 3,
    value: 172.65,
    at: 1000,
  }
  assert.deepEqual(describeListed(item), {
    title: 'JPY · column 3',
    host: 'www.example.org',
    url: 'https://www.example.org/rates',
    browser: false,
  })
  assert.equal(checkedEvery(item), 3600)
  assert.equal(isFresh(item, 1000 + 10800), true)
  assert.equal(isFresh(item, 1000 + 10801), false)
  assert.equal(isFresh({ ...item, paused: true }, 1001), false)
  assert.equal(isFresh({ ...item, at: undefined }, 1001), false)
  assert.equal(describeListed({ ...item, category: 'container', source: 'x' }).host, 'Old Dominion')
})
