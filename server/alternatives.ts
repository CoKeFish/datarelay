import { leagues, referenceUrl, tolerance, type Place, type Match } from '../src/alternatives'
import { Refusal, type Recipe } from '../src/recipe'
import { fetchPublic } from './public-fetch'

export async function places(name: string, lang: string): Promise<Place[]> {
  const city = name.trim()
  if (!/^[\p{L}\p{M} .'’-]{2,60}$/u.test(city)) throw new Refusal('Enter a city name.')
  const params = new URLSearchParams({
    name: city,
    count: '5',
    language: ['es', 'pt'].includes(lang) ? lang : 'en',
  })
  const raw = JSON.parse(
    (await fetchPublic('https://geocoding-api.open-meteo.com/v1/search?' + params)).body,
  )
  const out: Place[] = []
  for (const item of raw.results ?? []) {
    const { latitude, longitude, name, admin1, country } = item
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      typeof name !== 'string' ||
      !name
    )
      continue
    out.push({
      name: [...new Set([name, admin1, country].filter(Boolean))].join(', '),
      lat: Number(latitude.toFixed(4)),
      lon: Number(longitude.toFixed(4)),
    })
  }
  return out
}

export function scores(rows: unknown): Match[] {
  if (!Array.isArray(rows)) return []
  const games: Match[] = []
  for (const game of rows) {
    if (
      game?.matchIsFinished !== true ||
      !Number.isSafeInteger(game.matchID) ||
      !Array.isArray(game.matchResults)
    )
      continue
    const final = game.matchResults.filter(
      (result: { resultTypeID: number }) => result?.resultTypeID === 2,
    )
    if (final.length !== 1) continue
    const { pointsTeam1: a, pointsTeam2: b } = final[0]
    const home = game.team1?.shortName || game.team1?.teamName
    const away = game.team2?.shortName || game.team2?.teamName
    if (
      ![a, b].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      typeof home !== 'string' ||
      !home ||
      typeof away !== 'string' ||
      !away ||
      !Number.isFinite(Date.parse(game.matchDateTimeUTC))
    )
      continue
    games.push({
      id: game.matchID,
      date: game.matchDateTimeUTC,
      teams: [home, away],
      score: [a, b],
    })
  }
  return games
}
export async function matches(league: string) {
  if (!leagues.some((id) => id === league)) throw new Refusal('Unknown competition.')
  const load = async (key: string) =>
    JSON.parse((await fetchPublic('https://api.openligadb.de/getmatchdata/' + key)).body)
  const current = await load(league)
  const games = scores(current)
  const group = current[0]?.group?.groupOrderID
  const season = current[0]?.leagueSeason
  if (!games.length && Number.isInteger(group) && group > 1 && /^\d{4}$/.test(String(season))) {
    return scores(await load(league + '/' + season + '/' + (group - 1)))
  }
  return games
}

type Point = { time: number; value: number }
const hour = 3_600_000
const unavailable = 'MET Norway could not confirm this temperature. Try again later.'
const expired = 'The temperature readings are too far apart in time. Try again later.'
const cache = new Map<string, { start: number; data: Promise<Point[]> }>()

export function forecast(raw: string, url: string, now: number): Point[] {
  const { properties, geometry } = JSON.parse(raw)
  const { meta, timeseries } = properties ?? {}
  const params = new URL(url).searchParams
  const [lon, lat] = geometry?.coordinates ?? []
  const updated = Date.parse(meta?.updated_at)
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat - Number(params.get('lat'))) > 0.01 ||
    Math.abs(lon - Number(params.get('lon'))) > 0.01 ||
    meta?.units?.air_temperature !== 'celsius' ||
    !Array.isArray(timeseries) ||
    !Number.isFinite(updated) ||
    updated < now - 12 * hour ||
    updated > now + 5 * 60_000
  )
    throw new Refusal(unavailable, 'unreachable')
  const points: Point[] = []
  for (const item of timeseries) {
    const value = item?.data?.instant?.details?.air_temperature
    const time = Date.parse(item?.time)
    if (
      Number.isFinite(value) &&
      Math.abs(value) <= 100 &&
      time >= now - hour &&
      time < now + 5 * hour
    )
      points.push({ time, value })
  }
  if (!points.length) throw new Refusal(expired, 'unreachable')
  return points
}

// Keep just the hourly temperatures needed for the next three hours, including concurrent reads.
function reference(url: string, now: number) {
  for (const [key, entry] of cache) if (now - entry.start >= 3 * hour) cache.delete(key)
  const hit = cache.get(url)
  if (hit) return hit.data
  if (cache.size >= 1000) throw new Refusal(unavailable, 'unreachable')
  const data = fetchPublic(url)
    .then((page) => forecast(page.body, url, now))
    .catch(() => {
      if (cache.get(url)?.data === data) cache.delete(url)
      throw new Refusal(unavailable, 'unreachable')
    })
  cache.set(url, { start: now, data })
  return data
}

/** Compare the nearest hourly model value. Keep the primary reading unchanged. */
export async function compareTemperature(
  web: Recipe,
  body: string,
  value: number,
  now = Date.now(),
  get = reference,
) {
  const url = referenceUrl(web)
  if (!url) throw new Refusal('Invalid temperature comparison.')
  const raw = JSON.parse(body)
  const params = new URL(web.url).searchParams
  const time = raw.current?.time * 1000
  // The model reports the centre of a nearby grid cell, not the exact requested point.
  if (
    !Number.isFinite(raw.latitude) ||
    !Number.isFinite(raw.longitude) ||
    Math.abs(raw.latitude - Number(params.get('latitude'))) > 0.5 ||
    Math.abs(raw.longitude - Number(params.get('longitude'))) > 0.5
  )
    throw new Refusal('The weather provider returned another location.', 'disagreement')
  if (
    raw.current_units?.temperature_2m !== '°C' ||
    raw.current_units?.time !== 'unixtime' ||
    raw.current?.temperature_2m !== value ||
    !Number.isFinite(value) ||
    Math.abs(value) > 100
  )
    throw new Refusal('The source did not return a temperature in °C.', 'changed')
  if (!Number.isFinite(time) || time > now + 300_000 || time < now - hour / 2)
    throw new Refusal(expired, 'unreachable')
  const points = await get(url, now)
  const closest = [...points].sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time))[0]
  if (!closest || Math.abs(closest.time - time) > hour / 2)
    throw new Refusal(expired, 'unreachable')
  if (Math.abs(closest.value - value) > tolerance + 1e-9)
    throw new Refusal('Temperature mismatch: ' + value + ' / ' + closest.value, 'disagreement')
  return {
    comparison: closest,
    evidence: `Open-Meteo ${value} °C · ${new Date(time).toISOString()} / MET Norway ${closest.value} °C · ${new Date(closest.time).toISOString()} · ±${tolerance} °C`,
  }
}
