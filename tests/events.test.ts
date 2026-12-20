import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { nativeToScVal } from '@stellar/stellar-sdk'
import { publicationOf } from '../server/events'

/** A node that keeps events from ledger `oldest` on and answers in pages of two. */
function node(events: { ledger: number; seq: number; tx: string }[], oldest = 1) {
  const asked: number[] = []
  return {
    asked,
    getLatestLedger: async () => ({ sequence: 10_000 }) as never,
    async getEvents(request: { startLedger?: number; cursor?: string }) {
      if (request.startLedger !== undefined && request.startLedger < oldest) throw Error('too old')
      const from = request.cursor ? Number(request.cursor) : 0
      const kept = events.filter((e) => e.ledger >= (request.startLedger ?? 0) || request.cursor)
      asked.push(request.startLedger ?? -1)
      const page = kept.slice(from, from + 2)
      return {
        events: page.map((e) => ({ txHash: e.tx, value: nativeToScVal({ seq: BigInt(e.seq) }) })),
        cursor: from + 2 < kept.length ? String(from + 2) : '',
      } as never
    },
  }
}

test('the transaction of a reading is found among the recent events, page by page', async () => {
  const published = [
    { ledger: 9_000, seq: 48, tx: 'a' },
    { ledger: 9_200, seq: 49, tx: 'b' },
    { ledger: 9_400, seq: 50, tx: 'c' },
  ]
  assert.equal(await publicationOf(node(published), 'C', 72n, 50n), 'c')
  assert.equal(await publicationOf(node(published), 'C', 72n, 48n), 'a')
})
test('an older reading is looked for in a wider window, and nothing is invented', async () => {
  const old = node([{ ledger: 2_000, seq: 7, tx: 'old' }])
  assert.equal(await publicationOf(old, 'C', 5n, 7n), 'old')
  assert.ok(old.asked.length >= 2, 'it looked further back')
  // A node that kept no event of that reading gives no transaction.
  assert.equal(await publicationOf(node([], 8_000), 'C', 5n, 7n), undefined)
})
