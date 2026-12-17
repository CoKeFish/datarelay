import { useCallback, useEffect, useRef, useState } from 'react'
import {
  canPublish,
  event,
  isPublished,
  meta,
  read,
  restore,
  seed,
  storageKey,
  withReading,
  type ChainState,
  type Data,
  type Feed,
  type FeedState,
  type Log,
} from './engine'
import { hostname, valueText } from './sources'

const logLimit = 150
const trendLimit = 30
const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
export const host = (f: Feed) => (f.api ? meta(f).org : hostname(f.key))

/** Oracles, history and simulated payments of this browser, plus their publication. */
export function useWorkspace() {
  const [data, setData] = useState<Data>(restore)
  const [busy, setBusy] = useState<string[]>([])
  const [temporary, setTemporary] = useState(false)
  const pending = useRef(new Set<string>())

  const log = useCallback(
    (...entries: Log[]) =>
      setData((d) => ({ ...d, logs: [...entries, ...d.logs].slice(0, logLimit) })),
    [],
  )
  const patch = useCallback(
    (id: string, change: Partial<FeedState>) =>
      setData((d) => ({
        ...d,
        feeds: d.feeds.map((f) => (f.id === id ? { ...f, ...change } : f)),
      })),
    [],
  )
  /** One task per feed. A second request while one is running is ignored. */
  const exclusive = useCallback(async (id: string, task: () => Promise<void>) => {
    if (pending.current.has(id)) return
    pending.current.add(id)
    setBusy([...pending.current])
    try {
      await task()
    } finally {
      pending.current.delete(id)
      setBusy([...pending.current])
    }
  }, [])

  const sendToTestnet = useCallback(
    async (f: Feed) => {
      const saved = (chain: ChainState) => patch(f.id, { chain, chainError: undefined })
      try {
        // The Stellar SDK is only evaluated when someone publishes.
        const { publishFeed, testAccount } = await import('./testnet')
        const { chain, reading } = await publishFeed(f, await testAccount(), saved)
        // The service reads the source itself. Show exactly what it published.
        const isNew = reading.time !== f.readings[0].time
        const readings = isNew ? withReading(reading, f.readings) : f.readings
        patch(f.id, { chain, chainError: undefined, readings })
        log(event(f, 'Published to Testnet', `Feed #${chain.id} · sequence ${chain.seq}`, 'ok'))
      } catch (e) {
        const chainError = messageOf(e, 'Publication failed.')
        patch(f.id, { chainError })
        log(event(f, 'Publication failed', chainError, 'warn'))
      }
    },
    [log, patch],
  )
  const publish = useCallback(
    (f: Feed) => exclusive(f.id, () => sendToTestnet(f)),
    [exclusive, sendToTestnet],
  )

  const refresh = useCallback(
    (f: Feed, live = false) =>
      exclusive(f.id, async () => {
        const old = f.readings[0]
        // The first live reading replaces the sample instead of being compared with it.
        const replace = live && old.sample
        try {
          const r = await read(
            f,
            !live && old.sample,
            replace ? undefined : old.value,
            replace ? undefined : f.baseline,
          )
          const change: Partial<FeedState> = {
            error: undefined,
            baseline: replace ? r.value : f.baseline,
            readings: withReading(r, replace ? [] : f.readings),
            points: [...(replace ? [] : f.points), r.value].slice(-trendLimit),
          }
          patch(f.id, change)
          const shown = f.api ? String(r.value) : valueText(f.key, r.value)
          const title = r.sample ? 'Sample replayed' : 'Web reading accepted'
          log(event(f, title, shown + ' ' + meta(f).unit, 'ok'))
          const next: Feed = { ...f, ...change }
          if (next.chain && canPublish(next) && !isPublished(next)) await sendToTestnet(next)
        } catch (e) {
          const error = messageOf(e, 'Reading failed.')
          patch(f.id, { error })
          log(event(f, 'Reading blocked', error, 'warn'))
        }
      }),
    [exclusive, log, patch, sendToTestnet],
  )

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(data))
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- only the write reveals it
      setTemporary(true)
    }
  }, [data])

  useEffect(() => {
    const check = () => {
      for (const f of data.feeds) {
        const due = Date.now() - f.readings[0].time >= 60000 * f.interval
        if (due && !f.error && !f.paused) void refresh(f)
      }
    }
    check()
    const timer = setInterval(check, 10000)
    return () => clearInterval(timer)
  }, [data.feeds, refresh])

  function add(feeds: Feed[]) {
    setData((d) => ({ ...d, feeds: [...feeds, ...d.feeds] }))
    const origin = (f: Feed) =>
      f.readings[0].sample ? 'Sample' : f.api ? 'API reading' : 'Web reading'
    log(...feeds.map((f) => event(f, 'Oracle created', origin(f), 'ok')))
  }
  function togglePause(f: Feed) {
    patch(f.id, { paused: !f.paused })
    log(event(f, f.paused ? 'Oracle resumed' : 'Oracle paused', host(f)))
  }
  function remove(f: Feed) {
    setData((d) => ({ ...d, feeds: d.feeds.filter((x) => x.id !== f.id) }))
    log(event(f, 'Oracle deleted', host(f)))
  }
  function recordPaid(order: string) {
    setData((d) => ({ ...d, paid: [order, ...d.paid] }))
  }
  const reset = () => setData(seed())

  return {
    data,
    busy,
    temporary,
    log,
    add,
    togglePause,
    remove,
    recordPaid,
    reset,
    refresh,
    publish,
  }
}
export type Workspace = ReturnType<typeof useWorkspace>
