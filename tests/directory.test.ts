import { strict as assert } from 'node:assert'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileNames } from '../server/names'
import { createAdvice } from '../server/advice'
import { findNumbers } from '../server/page'
import { test } from 'node:test'
import { createDirectory } from '../server/directory'
import type { Registry } from '../src/chain'
import {
  checkedEvery,
  collapse,
  describeListed,
  inOrder,
  isFresh,
  nameOf,
  type Listed,
} from '../src/directory'
import { createReader } from '../server/read'
import { encodeSource, locatorText, type Locator } from '../src/recipe'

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
    title: 'JPY',
    host: 'www.example.org',
    url: 'https://www.example.org/rates',
    browser: false,
    position: 'JPY · column 3',
  })
  assert.equal(checkedEvery(item), 3600)
  assert.equal(isFresh(item, 1000 + 10800), true)
  assert.equal(isFresh(item, 1000 + 10801), false)
  assert.equal(isFresh({ ...item, paused: true }, 1001), false)
  assert.equal(isFresh({ ...item, at: undefined }, 1001), false)
  assert.equal(describeListed({ ...item, category: 'container', source: 'x' }).host, 'Old Dominion')
})

test('a number is named the way a person would say it, with words from its rule only', () => {
  const json = (...path: string[]): Locator => ({ kind: 'json', path })
  assert.equal(nameOf(json('rates', 'JPY')), 'rates · JPY')
  assert.equal(nameOf(json('_embedded', 'records', '?code=AQUA', 'price')), 'AQUA · price')
  assert.equal(
    nameOf(json('1174180', 'data', 'price_overview', 'final')),
    '1174180 · price overview · final',
  )
  assert.equal(
    nameOf({ kind: 'offer', packageId: '82712', currency: 'COP', metric: 'price' }),
    'Price · package 82712',
  )
  // "uf · valor" says no more than "uf", and the name of the record says it best.
  assert.equal(nameOf(json('uf', 'valor')), 'uf')
  assert.equal(nameOf(json('uf', 'valor'), 'Unidad de fomento (UF)'), 'Unidad de fomento (UF)')
  assert.equal(nameOf(json('blue', 'compra'), 'Blue'), 'Blue · compra')
  // With nothing left to say, the exact position is the name.
  assert.equal(nameOf(json('data')), locatorText(json('data')))
})

test('a price takes the market that its address names, only when its own name says too little', () => {
  const title = (url: string, ...path: string[]) => {
    const web = { url, locator: { kind: 'json' as const, path }, decimal: '.' as const, divide: 1 }
    const listed = { category: 'web', source: encodeSource(web) } as Listed
    return describeListed(listed).title
  }
  const coinbase = 'https://api.coinbase.com/v2/prices/XLM-USD/spot'
  assert.equal(title(coinbase, 'data', 'amount'), 'XLM / USD')
  const bitstamp = 'https://www.bitstamp.net/api/v2/ticker/xlmusd/'
  assert.equal(title(bitstamp, 'last'), 'XLM / USD · last')
  assert.equal(title(bitstamp, 'volume'), 'volume')
  assert.equal(title('https://example.org/prices/today', 'price'), 'price')
})

test('a table cell takes the heading of its column once a reader of the server knows it', async () => {
  const cell: Locator = {
    kind: 'table',
    table: '',
    tableNth: 0,
    row: 'XLMstellar.org',
    rowNth: 0,
    column: 4,
  }
  // The rule only has the number of the column, and the page joins a code with its site.
  assert.equal(nameOf(cell), 'XLM stellar.org')
  assert.equal(nameOf(cell, 'XLMstellar.org · Payments'), 'XLM stellar.org · Payments')
  // A plural keeps its letter, and an ordinary row is left as it is.
  assert.equal(nameOf({ ...cell, row: 'ETFs' }, 'ETFs · Assets'), 'ETFs · Assets')
  assert.equal(nameOf({ ...cell, row: 'JPY' }, 'JPY · Spot'), 'JPY · Spot')
  // The directory hands on what the reader remembers, by the source of the rule.
  const { registry } = fakeRegistry()
  const named = createDirectory(
    async () => registry as never,
    (asked) => (asked === source ? 'JPY · Spot' : undefined),
  )
  const [first] = (await named.list()).feeds
  assert.equal(first.label, 'JPY · Spot')
  assert.equal(describeListed(first).title, 'JPY · Spot')
  // A server that keeps the names on disk has them again right after a restart.
  const reader = createReader(undefined, [], {
    load: () => ({ [source]: 'JPY · Spot' }),
    save() {},
  })
  assert.equal(reader.nameOf(source), 'JPY · Spot')
  assert.equal(createReader().nameOf(source), undefined)
  const plain = createDirectory(async () => registry as never)
  assert.equal((await plain.list()).feeds[0].label, undefined)
})

test('concurrent table readings survive a restart and a changed heading replaces the old one', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'datarelay-names-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const file = join(folder, 'names.json')
  await writeFile(file, '{')
  const reader = (heading: string) =>
    createReader(
      async () => ({
        html: `<table><thead><tr><th>Code</th><th>${heading}</th></tr></thead>
      <tbody><tr><td>JPY</td><td>150</td></tr><tr><td>USD</td><td>1</td></tr></tbody></table>`,
        data: [],
        marked: false,
      }),
      [],
      fileNames(file),
    )
  const cell = (row: string) =>
    ({
      url: 'https://example.org/rates',
      decimal: '.',
      divide: 1,
      via: 'browser',
      unit: '',
      locator: { kind: 'table', table: '', tableNth: 0, row, rowNth: 0, column: 1 },
    }) as const
  const first = reader('Spot')
  await Promise.all(['JPY', 'USD'].map((row) => first.readOrigin({ key: 'web', web: cell(row) })))
  const restarted = reader('Sell')
  assert.equal(restarted.nameOf(encodeSource(cell('JPY'))), 'JPY · Spot')
  assert.equal(restarted.nameOf(encodeSource(cell('USD'))), 'USD · Spot')
  await restarted.readOrigin({ key: 'web', web: cell('JPY') })
  assert.equal(reader('Sell').nameOf(encodeSource(cell('JPY'))), 'JPY · Sell')
})

test('only the first visitor waits for the list, and an old one is renewed behind the answer', async (t) => {
  const start = 1_800_000_000_000
  t.mock.timers.enable({ apis: ['Date'], now: start })
  const { seq, registry } = fakeRegistry()
  const directory = createDirectory(() => Promise.resolve(registry))
  await directory.list()
  seq[2] = 1n
  t.mock.timers.setTime(start + 10 * 60 * 1000)
  // The old list comes at once and says its age, so the page knows to ask again.
  const old = await directory.list()
  assert.equal(old.feeds.find((f) => f.id === 2)?.seq, 0)
  assert.equal(old.updated, start / 1000)
  await new Promise((done) => setImmediate(done))
  const { feeds, updated } = await directory.list()
  assert.equal(feeds.find((f) => f.id === 2)?.seq, 1)
  assert.equal(updated, (start + 10 * 60 * 1000) / 1000)
})

test('the same data registered many times is one row, with the copy to prefer', () => {
  const base: Listed = {
    id: 0,
    owner: 'GOWNER',
    publisher: 'GPUB',
    category: 'web',
    source,
    unit: 'JPY',
    maxAge: 10800,
    paused: false,
    seq: 1,
    value: 172.65,
    at: 15000,
  }
  const feeds: Listed[] = [
    // The most readings, but the last one expired.
    { ...base, id: 1, seq: 9, at: 1000 },
    { ...base, id: 2 },
    // Kept updated by the service.
    { ...base, id: 3, publisher: 'GSERVICE' },
    // Another unit is other data.
    { ...base, id: 4, seq: 5, unit: 'USD' },
  ]
  const rows = collapse(feeds, 20000, 'GSERVICE')
  assert.deepEqual(
    rows.map((row) => [row.item.id, row.copies.map((copy) => copy.id)]),
    [
      [3, [2, 1]],
      [4, []],
    ],
  )
  // A copy that does not say its unit joins the ones that do, and those are shown.
  const bare = [
    { ...base, id: 6, seq: 8, unit: 'unitless', publisher: 'GSERVICE' },
    { ...base, id: 7, publisher: 'GSERVICE' },
  ]
  assert.deepEqual(
    collapse(bare, 20000, 'GSERVICE').map((row) => [row.item.id, row.copies.length]),
    [[7, 1]],
  )
  // Someone else's label does not take the place of an oracle of the service.
  assert.equal(
    collapse([bare[0], { ...base, id: 8, unit: 'USD' }], 20000, 'GSERVICE')[0].item.id,
    6,
  )
  // With two different units nobody can tell which copy the bare one belongs to.
  assert.equal(collapse([...bare, { ...base, id: 8, unit: 'USD' }], 20000).length, 3)
  // The oracle with most readings comes first.
  assert.deepEqual(
    inOrder(rows, 20000).map((row) => row.item.id),
    [4, 3],
  )
  // An expired reading goes after every reading in force.
  const expired = collapse([{ ...base, id: 5, seq: 50, at: 1000, unit: 'EUR' }], 20000)
  assert.deepEqual(
    inOrder([...expired, ...rows], 20000).map((row) => row.item.id),
    [4, 3, 5],
  )
})

test('Explore shows the name that the agent gave, and the agent never sees a year as a value', async () => {
  const url = 'https://www.example.org/rates'
  const html =
    '<table><tr><th>Currency</th><th>Year</th><th>Spot</th></tr>' +
    '<tr><td>JPY</td><td>2026</td><td>172.87</td></tr></table><p>Copyright of the bank 2026</p>'
  const lines: number[] = []
  let name = 'Yen per euro'
  const author = {
    pick: async () => undefined,
    async relevant(candidates: { value: number }[]) {
      lines.push(...candidates.map(({ value }) => value))
      return { numbers: [{ index: 0, divide: 1, unit: 'JPY', name }], lists: [] }
    },
    describe: async () => [],
  }
  const found = findNumbers(html, 'text/html')
  const shown = { url, ...found, pages: [] }
  const examine = async () => ({ shown, context: '' }) as never
  let saved: Record<string, string> = {}
  const store = { load: () => saved, save: (all: Record<string, string>) => void (saved = all) }
  const advice = createAdvice(author, examine, store)
  const page = { url, deep: false, language: 'en' }
  assert.equal(advice.namesOf(source), undefined)
  await advice.relevant(page, 'visitor')
  assert.deepEqual(lines, [172.87])
  // Nothing is kept for a number that has no oracle.
  assert.deepEqual(saved, {})
  const { registry } = fakeRegistry()
  const list = async (given: typeof advice) =>
    (await createDirectory(async () => registry, undefined, given.namesOf).list()).feeds[0]
  const [listed] = [await list(advice)]
  assert.deepEqual(listed.names, { en: 'Yen per euro' })
  assert.equal(describeListed(listed, 'en').title, 'Yen per euro')
  // In a language the agent was not asked in, the page names it.
  assert.equal(describeListed(listed, 'es').title, 'JPY')
  // A page that came empty costs no question and is looked at again.
  let html2 = '<p>Loading</p>'
  const often = createAdvice(author, async () => {
    const now = findNumbers(html2, 'text/html')
    return { shown: { url, ...now, pages: [] }, context: '' } as never
  })
  assert.deepEqual(await often.relevant(page, 'visitor'), { numbers: [], lists: [] })
  html2 = html
  assert.equal((await often.relevant(page, 'visitor')).numbers.length, 1)
  // A restart keeps the name, and a later answer does not change it.
  name = 'Another name'
  const later = createAdvice(author, examine, store)
  await later.relevant(page, 'visitor')
  assert.deepEqual((await list(later)).names, { en: 'Yen per euro' })
})
