import { useCallback, useEffect, useRef, useState } from 'react'
import {
  canPublish,
  event,
  isPublished,
  isManaged,
  meta,
  offline,
  read,
  restore,
  seed,
  serviceInfo,
  storageKey,
  withReading,
  type ChainState,
  type Data,
  type Feed,
  type FeedState,
  type Log,
} from './engine'
import { Refusal } from './recipe'
import { hostname, isFreight, valueText } from './sources'

const logLimit = 150
const trendLimit = 30
const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
export type PublicationStages = Record<string, 'prepare' | 'register' | 'publish'>
export const host = (f: Feed) => (f.web ? meta(f).org : hostname(f.key))

/** Oracles, history and simulated payments of this browser, plus their publication. */
export function useWorkspace() {
  const [data, setData] = useState<Data>(restore)
  const [busy, setBusy] = useState<string[]>([])
  // Publication progress is transient. Persist only the registry's actual responses.
  const [stages, setStages] = useState<PublicationStages>({})
  const stage = useCallback((feeds: Feed[], step?: PublicationStages[string]) => {
    setStages((previous) => {
      const next = { ...previous }
      for (const feed of feeds) {
        if (step) next[feed.id] = step
        else delete next[feed.id]
      }
      return next
    })
  }, [])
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
  const exclusive = useCallback(async (ids: string[], task: () => Promise<void>) => {
    if (ids.some((id) => pending.current.has(id))) return
    ids.forEach((id) => pending.current.add(id))
    setBusy([...pending.current])
    try {
      await task()
    } finally {
      ids.forEach((id) => pending.current.delete(id))
      setBusy([...pending.current])
    }
  }, [])

  const sendToTestnet = useCallback(
    async (f: Feed) => {
      if (f.chainError) patch(f.id, { chainError: undefined })
      stage([f], f.chain ? 'publish' : 'prepare')
      const saved = (chain: ChainState) => {
        patch(f.id, { chain, chainError: undefined })
        stage([f], 'publish')
      }
      try {
        // The Stellar SDK is only evaluated when someone publishes.
        const { publishFeed, testAccount } = await import('./testnet')
        const account = await testAccount()
        if (!f.chain) stage([f], 'register')
        const { chain, reading } = await publishFeed(f, account, saved)
        // The service reads the source itself. Show exactly what it published.
        const isNew = reading.time !== f.readings[0].time
        const readings = isNew ? withReading(reading, f.readings) : f.readings
        patch(f.id, { chain, chainError: undefined, readings })
        stage([f])
        log(
          event(
            f,
            chain.checkedAt ? 'Unchanged · no transaction' : 'Published to Testnet',
            `Feed #${chain.id} · sequence ${chain.seq}`,
            'ok',
          ),
        )
      } catch (e) {
        const chainError = messageOf(e, 'Publication failed.')
        patch(f.id, { chainError })
        log(event(f, 'Publication failed', chainError, 'warn'))
      }
    },
    [log, patch, stage],
  )
  const sendGroupToTestnet = useCallback(
    async (members: Feed[]) => {
      const [first] = members
      for (const member of members)
        if (member.chainError) patch(member.id, { chainError: undefined })
      stage(members, 'prepare')
      try {
        const { publishGroup, testAccount } = await import('./testnet')
        const saved = (id: string, chain: ChainState) => {
          patch(id, { chain, chainError: undefined })
          if (id === first.id) stage(members, 'publish')
        }
        const account = await testAccount()
        stage(members, 'register')
        const published = await publishGroup(members, account, saved)
        published.forEach(({ id, chain, reading }, i) => {
          const { readings } = members[i]
          const isNew = reading.time !== readings[0].time
          patch(id, {
            chain,
            chainError: undefined,
            readings: isNew ? withReading(reading, readings) : readings,
          })
        })
        stage(members)
        const detail = `composite #${published[0].chain.group} · ${members.length} values`
        log(event(first, 'Composite published to Testnet', detail, 'ok'))
      } catch (e) {
        const chainError = messageOf(e, 'Publication failed.')
        for (const member of members) patch(member.id, { chainError })
        log(event(first, 'Publication failed', chainError, 'warn'))
      }
    },
    [log, patch, stage],
  )
  /**
   * The service creates the oracles. Without a passkey it also owns them and this browser
   * signs nothing. With one, the wallet consents and becomes the owner.
   */
  const sendThroughService = useCallback(
    async (members: Feed[]) => {
      const [first] = members
      const wallet = first.ownedBy
      for (const member of members)
        if (member.chainError) patch(member.id, { chainError: undefined })
      stage(members, wallet ? 'prepare' : 'register')
      try {
        const published = wallet
          ? await (
              await import('./wallet')
            ).createOwned(members, wallet, () => stage(members, 'register'))
          : await (await import('./testnet')).createPublic(members)
        published.forEach(({ id, chain, reading }, i) => {
          const { readings } = members[i]
          const isNew = reading.time !== readings[0].time
          patch(id, {
            chain,
            chainError: undefined,
            readings: isNew ? withReading(reading, readings) : readings,
          })
        })
        stage(members)
        const { group } = published[0].chain
        if (group)
          log(
            event(
              first,
              'Composite published to Testnet',
              `composite #${group} · ${members.length} values`,
              'ok',
            ),
          )
        else
          log(
            ...published.map(({ chain }, i) => {
              const found = chain.reused && !chain.renewed
              return event(
                members[i],
                found ? 'Existing oracle found' : 'Published to Testnet',
                `Feed #${chain.id} · sequence ${chain.seq}`,
                found ? 'info' : 'ok',
              )
            }),
          )
      } catch (e) {
        const chainError = messageOf(e, 'Publication failed.')
        for (const member of members) patch(member.id, { chainError })
        log(event(first, 'Publication failed', chainError, 'warn'))
      }
    },
    [log, patch, stage],
  )
  /** Who registers: the service when it offers to, and otherwise an account of this browser. */
  const create = useCallback(
    async (feeds: Feed[]) => {
      if (feeds[0].ownedBy || (await serviceInfo()).creates) return sendThroughService(feeds)
      // Independent transactions share one signer and must be submitted in sequence.
      // Group creation uses the contract's batch call.
      if (feeds[0].group) return sendGroupToTestnet(feeds)
      for (const feed of feeds) await sendToTestnet(feed)
    },
    [sendThroughService, sendGroupToTestnet, sendToTestnet],
  )
  /** A composite oracle goes on-chain as a whole. Afterwards each member updates alone. */
  function publish(f: Feed) {
    const members = data.feeds.filter((member) => f.group && member.group?.id === f.group.id)
    const whole = members.length > 1 && members.every((member) => !member.chain)
    const batch = whole ? members : [f]
    return exclusive(
      batch.map((m) => m.id),
      async () => {
        // Nothing of it is on-chain yet: create it the way this server creates.
        if (batch.every((m) => !m.chain)) return create(batch)
        return whole ? sendGroupToTestnet(members) : sendToTestnet(f)
      },
    )
  }

  const refresh = useCallback(
    (f: Feed, live = false) =>
      exclusive([f.id], async () => {
        const old = f.readings[0]
        // The first live reading replaces the sample instead of being compared with it.
        const replace = live && old.sample
        try {
          const r = await read(f, !live && old.sample, {
            previous: replace ? undefined : old.value,
            baseline: replace ? undefined : f.baseline,
            maxChange: f.maxChange,
          })
          const change: Partial<FeedState> = {
            error: undefined,
            problem: undefined,
            baseline: replace ? r.value : f.baseline,
            readings: withReading(r, replace ? [] : f.readings),
            points: [...(replace ? [] : f.points), r.value].slice(-trendLimit),
          }
          if (f.chain && isManaged(f) && (isFreight(f.key) || f.chain.reused)) {
            const { confirmedChain } = await import('./testnet')
            change.chain = await confirmedChain(f.chain, f).catch(() => f.chain)
          }
          patch(f.id, change)
          const shown = f.web ? String(r.value) : valueText(f.key, r.value)
          const title = r.sample ? 'Sample replayed' : 'Web reading accepted'
          log(event(f, title, shown + ' ' + meta(f).unit, 'ok'))
          const next: Feed = { ...f, ...change }
          if (next.chain && !isManaged(next) && canPublish(next) && !isPublished(next))
            await sendToTestnet(next)
        } catch (e) {
          const error = messageOf(e, 'Reading failed.')
          patch(f.id, { error, problem: e instanceof Refusal ? e.reason : undefined })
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
    if (offline) {
      log(...feeds.map((f) => event(f, 'Oracle created', 'Sample', 'ok')))
      return
    }
    // Reserve all IDs immediately, so nothing else starts on them meanwhile.
    void exclusive(
      feeds.map((f) => f.id),
      () => create(feeds),
    )
  }
  function togglePause(f: Feed) {
    patch(f.id, { paused: !f.paused })
    log(event(f, f.paused ? 'Oracle resumed' : 'Oracle paused', host(f)))
  }
  function remove(f: Feed) {
    stage([f])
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
    stages,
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
