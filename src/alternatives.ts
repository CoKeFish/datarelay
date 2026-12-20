import { popularFor } from './popular'
import type { Recipe, WebField } from './recipe'

export type Place = { name: string; lat: number; lon: number }
export type Match = { id: number; date: string; teams: [string, string]; score: [number, number] }
export const leagues = ['bl1', 'bl2', 'ucl'] as const
export const temperatureCheck = 'met-no-3c-v1'
export const tolerance = 3

/** Only recognize whole domains. A number in an opaque weather.com location ID is not a coordinate. */
export function alternativeFor(url: URL, request = '', failed = false) {
  const host = url.hostname.replace(/\.$/, '')
  const matches = (name: string) => host === name || host.endsWith('.' + name)
  if (
    host === 'weather.com' ||
    host === 'www.weather.com' ||
    (failed &&
      (matches('accuweather.com') || /\b(temperature|temperatura|weather|clima)\b/i.test(request)))
  )
    return 'weather'
  if (
    ['flashscore.com', 'flashscore.es', 'flashscore.com.br', 'flashscore.co', 'flashscore.pt'].some(
      matches,
    ) ||
    (failed && /\b(football|soccer|fútbol|futbol|futebol)\b/i.test(request))
  )
    return 'football'
}

// A bare domain is enough for a suggestion. Other sources retain the HTTPS URL check.
export function providerAddress(address: string) {
  const text = address.trim().split('#')[0]
  if (!/^[a-z0-9.-]+(?:[/?]|$)/i.test(text) || !URL.canParse('https://' + text)) return text
  const candidate = new URL('https://' + text)
  return alternativeFor(candidate) || popularFor(candidate) ? candidate.href : text
}

export function locationHint(url: URL, request = '') {
  const requested = request
    .trim()
    .match(
      /^(?:temperature|temperatura|weather|clima)(?: actual| atual)? (?:in|de|en|em|para) ([\p{L}\p{M} .'’-]{2,50})$/iu,
    )
  if (requested) return requested[1]
  if (!['weather.com', 'www.weather.com'].includes(url.hostname)) return ''
  const part = url.pathname.match(/\/l\/([^/]+)/i)?.[1]
  try {
    const words = (part ? decodeURIComponent(part) : (url.searchParams.get('q') ?? ''))
      .split(/[:+,]/)[0]
      .trim()
    return /^[\p{L}\p{M} .'’-]{2,50}$/u.test(words) && !/^[a-f]{12,}$/i.test(words) ? words : ''
  } catch {
    return ''
  }
}

export function temperatureUrl(lat: number, lon: number) {
  return (
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    lat +
    '&longitude=' +
    lon +
    '&current=temperature_2m&timeformat=unixtime'
  )
}
export function temperature(place: Place, verify: boolean): WebField {
  return {
    url: temperatureUrl(place.lat, place.lon),
    locator: { kind: 'json', path: ['current', 'temperature_2m'] },
    decimal: '.',
    divide: 1,
    unit: '°C',
    ...(verify ? { check: temperatureCheck } : {}),
  }
}

/** Derive the second address only from the exact Celsius recipe. No arbitrary callback URL. */
export function referenceUrl(web: Recipe) {
  if (
    web.check !== temperatureCheck ||
    web.via ||
    web.divide !== 1 ||
    web.decimal !== '.' ||
    web.locator.kind !== 'json' ||
    web.locator.path.length !== 2 ||
    web.locator.path[0] !== 'current' ||
    web.locator.path[1] !== 'temperature_2m'
  )
    return
  const { searchParams } = new URL(web.url)
  const lat = Number(searchParams.get('latitude')),
    lon = Number(searchParams.get('longitude'))
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    Number(lat.toFixed(4)) !== lat ||
    Number(lon.toFixed(4)) !== lon ||
    temperatureUrl(lat, lon) !== web.url
  )
    return
  return 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + lat + '&lon=' + lon
}

export function goals(match: Match, team: 0 | 1): WebField {
  return {
    url: 'https://api.openligadb.de/getmatchdata/' + match.id,
    locator: { kind: 'json', path: ['matchResults', '?resultTypeID=2', 'pointsTeam' + (team + 1)] },
    decimal: '.',
    divide: 1,
    unit: 'goals',
  }
}
