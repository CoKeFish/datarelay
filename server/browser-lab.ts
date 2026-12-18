import { isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { publicUrl, Refusal } from '../src/recipe'

export type Profile = {
  name: string
  address?: string
  locale: string
  timezoneId: string
  viewport: { width: number; height: number }
}

function record(value: unknown, fields: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => fields.includes(key))
  )
}

function parseProfile(raw: unknown, addresses: Set<string>): Profile {
  if (!record(raw, ['name', 'address', 'locale', 'timezoneId', 'width', 'height']))
    throw Error('Unexpected browser lab profile option.')
  const { name, address, locale = 'en-US', timezoneId = 'UTC', width = 1280, height = 800 } = raw
  if (typeof name !== 'string' || !/^[a-z0-9-]{1,32}$/.test(name))
    throw Error('Use a short lowercase profile name.')
  if (
    address !== undefined &&
    (typeof address !== 'string' || !isIPv4(address) || !addresses.has(address))
  )
    throw Error('The requested IPv4 address is not assigned to this browser worker.')
  if (
    typeof locale !== 'string' ||
    !Intl.DateTimeFormat.supportedLocalesOf(locale).length ||
    typeof timezoneId !== 'string'
  )
    throw Error('Invalid locale or time zone.')
  // Reject unknown zones at startup, before any page can be visited.
  const format = new Intl.DateTimeFormat(locale, { timeZone: timezoneId })
  if (
    typeof width !== 'number' ||
    !Number.isInteger(width) ||
    width < 760 ||
    width > 1920 ||
    typeof height !== 'number' ||
    !Number.isInteger(height) ||
    height < 400 ||
    height > 1200
  )
    throw Error('Use a viewport between 760x400 and 1920x1200.')
  return {
    name,
    address,
    locale: Intl.getCanonicalLocales(locale)[0],
    timezoneId: format.resolvedOptions().timeZone,
    viewport: { width, height },
  }
}

/** Server configuration only. Never accept profile overrides or connection parameters from a URL. */
export function browserLab(config?: string) {
  if (!config?.trim()) return
  const raw: unknown = JSON.parse(config)
  if (
    !record(raw, ['hosts', 'profiles']) ||
    !Array.isArray(raw.hosts) ||
    !raw.hosts.length ||
    !Array.isArray(raw.profiles) ||
    !raw.profiles.length ||
    raw.profiles.length > 12
  )
    throw Error('BROWSER_LAB needs explicit hosts and 1 to 12 profiles.')
  const hosts = new Set<string>()
  for (const host of raw.hosts) {
    if (
      typeof host !== 'string' ||
      !/^[a-z0-9.-]+$/.test(host) ||
      host.endsWith('.') ||
      new URL(publicUrl('https://' + host)).hostname !== host
    )
      throw Error('Use exact lowercase public hostnames in BROWSER_LAB.')
    hosts.add(host)
  }
  const addresses = new Set(
    Object.values(networkInterfaces()).flatMap((entries) =>
      (entries ?? [])
        .filter((entry) => entry.family === 'IPv4' && !entry.internal)
        .map((entry) => entry.address),
    ),
  )
  const profiles = raw.profiles.map((item: unknown) => parseProfile(item, addresses))
  if (new Set(profiles.map((p) => p.name)).size !== profiles.length)
    throw Error('Duplicate browser lab profile name.')

  // The worker serializes pages. Each host advances only after a successful read.
  const next = new Map<string, number>()
  const recent = new Map<string, { profile: Profile; time: number }>()
  async function run<T>(
    query: { url: string; shot: boolean },
    visit: (profile: Profile) => Promise<T>,
  ) {
    const host = new URL(publicUrl(query.url)).hostname
    if (!hosts.has(host)) throw new Refusal('This host is outside the browser lab.', 'blocked')
    const index = next.get(host) ?? 0
    const prior = recent.get(query.url)
    // Keep evidence in the same region and format as the inspection it illustrates.
    const profile =
      query.shot && prior && Date.now() - prior.time < 120_000 ? prior.profile : profiles[index]
    const result = await visit(profile)
    if (!query.shot) {
      next.set(host, (index + 1) % profiles.length)
      recent.delete(query.url)
      recent.set(query.url, { profile, time: Date.now() })
      if (recent.size > 20) recent.delete(recent.keys().next().value!)
    }
    return result
  }
  return { hosts, run }
}

export function contextProfile(profile: Profile, version: string) {
  const { locale, timezoneId, viewport, name } = profile
  return {
    locale,
    timezoneId,
    viewport,
    userAgent: 'DataRelayLab/1.0 (' + name + ') Chromium/' + version,
  }
}
