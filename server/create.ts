// What a visitor may ask the service to create, and how often. The service owns and pays
// for the oracles it creates this way, so both are bounded here.
import { decodeSource } from '../src/recipe'
import type { Origin } from '../src/rule'
import { keys, periods, type Key } from '../src/sources'

/** A composite oracle holds this many numbers at most. */
export const mostItems = 8
const changes = [0.25, 0.5, 1, null]

export type Wanted = {
  origins: Origin[]
  minutes: number
  change: number | null
  group?: string
  /** An oracle that exists is published again only when its reading changed or is about to expire. */
  inForce?: boolean
}

/** Read a request to create. A mistake is named, and nothing else gets through. */
export function parseWanted(body: unknown): Wanted {
  const { items, minutes, change = 0.25, group, inForce } = (body ?? {}) as Record<string, unknown>
  if (!Array.isArray(items) || !items.length || items.length > mostItems)
    throw Error(`Send between 1 and ${mostItems} numbers.`)
  if (typeof minutes !== 'number' || !Object.hasOwn(periods, minutes))
    throw Error('Choose one of the refresh intervals.')
  if (!changes.includes(change as number | null)) throw Error('Choose one of the change limits.')
  if (group !== undefined && (typeof group !== 'string' || !group.trim() || group.length > 32))
    throw Error('A group name has between 1 and 32 characters.')
  const origins = items.map((item: unknown): Origin => {
    const { key, source, unit = '' } = (item ?? {}) as Record<string, unknown>
    if (typeof key === 'string' && keys.includes(key as Key)) return { key: key as Key }
    const recipe = typeof source === 'string' ? decodeSource(source) : null
    if (
      !recipe ||
      typeof unit !== 'string' ||
      unit.length > 10 ||
      (recipe.check && unit !== '°C' && unit !== 'C')
    )
      throw Error('Each number needs a valid source.')
    return { key: 'web', web: { ...recipe, unit } }
  })
  return {
    origins,
    minutes,
    change: change as number | null,
    group: typeof group === 'string' && origins.length > 1 ? group.trim() : undefined,
    inForce: inForce === true || undefined,
  }
}

/**
 * How many creations one connection and the whole service accept. A request counts for
 * every number it asks for, since each one is an oracle the service will pay to update.
 */
export function limiter(perHour = 12, perDay = 300) {
  const byCaller = new Map<string, number[]>()
  let all: number[] = []
  const hour = 3600_000
  return {
    allow(caller: string, size = 1, at = Date.now()) {
      const mine = (byCaller.get(caller) ?? []).filter((time) => at - time < hour)
      all = all.filter((time) => at - time < 24 * hour)
      if (mine.length + size > perHour || all.length + size > perDay) {
        byCaller.set(caller, mine)
        return false
      }
      const times = Array<number>(size).fill(at)
      byCaller.set(caller, [...mine, ...times])
      all.push(...times)
      // Callers that stopped asking are forgotten.
      for (const [name, list] of byCaller)
        if (list.every((time) => at - time >= hour)) byCaller.delete(name)
      return true
    },
  }
}
