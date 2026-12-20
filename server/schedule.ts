import type { Observation } from '../src/chain'
import { heartbeatSeconds, isDue, needsPublication } from '../src/rule'

/** Only skipped checks need a local clock. A restart can cause an extra read, never a
 * new publication by itself. The registry remains the authority for the heartbeat. */
export function createSchedule() {
  const skipped = new Map<bigint, { seq: bigint; at: number }>()
  return {
    retain(ids: bigint[]) {
      const followed = new Set(ids)
      for (const id of skipped.keys()) if (!followed.has(id)) skipped.delete(id)
    },
    due(id: bigint, previous: Observation | undefined, maxAge: number, now: number) {
      if (!previous) return true
      const published = Number(previous.observed_at)
      const last = skipped.get(id)
      const checked = last?.seq === previous.seq ? Math.max(last.at, published) : published
      return now - published >= heartbeatSeconds(maxAge) || isDue(now - checked, maxAge)
    },
    shouldSend(
      previous: Observation | undefined,
      next: Observation,
      maxAge: number,
      scheduled: boolean,
    ) {
      if (!previous || needsPublication(previous, next, maxAge)) return true
      if (scheduled) skipped.set(next.feed_id, { seq: previous.seq, at: Number(next.observed_at) })
      return false
    },
  }
}
