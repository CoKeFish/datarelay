// The transaction that published a given reading, found in the events of the registry.
// The registry emits `published` with the feed number as a topic on every reading, and a
// node keeps a few days of events. A reading older than that has no transaction to show.
import { nativeToScVal, scValToNative, type rpc } from '@stellar/stellar-sdk'

type Events = Pick<rpc.Server, 'getEvents' | 'getLatestLedger'>
/** Ledgers looked back, nearest first: about four hours, a day, and what a node keeps. */
const windows = [3_000, 20_000, 120_000]
const mostPages = 20

export async function publicationOf(node: Events, registry: string, feed: bigint, seq: bigint) {
  const topics = [
    [
      nativeToScVal('published', { type: 'symbol' }).toXDR('base64'),
      nativeToScVal(feed, { type: 'u64' }).toXDR('base64'),
    ],
  ]
  const filters = [{ type: 'contract' as const, contractIds: [registry], topics }]
  const latest = (await node.getLatestLedger()).sequence
  for (const span of windows) {
    let request: rpc.Server.GetEventsRequest = {
      startLedger: Math.max(1, latest - span),
      filters,
      limit: 200,
    }
    for (let page = 0; page < mostPages; page++) {
      const found: rpc.Api.GetEventsResponse | undefined = await node
        .getEvents(request)
        .catch(() => undefined)
      // A start older than the node keeps is refused: the next window is wider still.
      if (!found) break
      const match = found.events.find((event) => BigInt(scValToNative(event.value).seq) === seq)
      if (match) return match.txHash
      if (!found.events.length || !found.cursor) break
      request = { filters, cursor: found.cursor, limit: 200 }
    }
  }
  return undefined
}
