import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTemperature, forecast, scores, matches, places } from '../server/alternatives'
import { parseWanted } from '../server/create'
import { pick } from '../server/page'
import { failureOf } from '../server/read'
import {
  alternativeFor,
  providerAddress,
  goals,
  locationHint,
  referenceUrl,
  temperature,
} from '../src/alternatives'
import { decodeSource, encodeSource, Refusal } from '../src/recipe'
import { rulePreimage } from '../src/rule'

const bogota = { name: 'Bogotá', lat: 4.6097, lon: -74.0817 }
const web = temperature(bogota, true)
const now = Date.UTC(2026, 11, 19, 14, 15)
const point = { time: now - 900_000, value: 14.4 }
const raw = {
  current: { time: now / 1000, temperature_2m: 15.9 },
  current_units: { time: 'unixtime', temperature_2m: '°C' },
  latitude: 4.67,
  longitude: -74.11,
}
const body = JSON.stringify(raw)

test('a known source or a failed request with a clear subject offers a relevant alternative', () => {
  assert.equal(providerAddress('weather.com'), 'https://weather.com/')
  assert.equal(providerAddress('example.org'), 'example.org')
  assert.equal(alternativeFor(new URL('https://weather.com/es/')), 'weather')
  assert.equal(alternativeFor(new URL('https://www.flashscore.com.br/')), 'football')
  for (const host of [
    'api.weather.com',
    'weather.com.example.org',
    'notflashscore.com',
    'example.com',
  ]) {
    const url = new URL('https://' + host)
    assert.equal(alternativeFor(url, 'temperatura'), undefined)
    assert.equal(alternativeFor(url, 'temperatura', true), 'weather')
    assert.equal(alternativeFor(url, 'fútbol', true), 'football')
    assert.equal(alternativeFor(url, 'value', true), undefined)
  }
})

test('the city can come from the address or request, never a provider ID or an unrelated query', () => {
  assert.equal(
    locationHint(new URL('https://weather.com/weather/today/l/Bogot%C3%A1+Colombia')),
    'Bogotá',
  )
  assert.equal(locationHint(new URL('https://weather.com/weather/today/l/088951ebc')), '')
  assert.equal(locationHint(new URL('https://weather.com/weather/today/l/%zz')), '')
  assert.equal(locationHint(new URL('https://example.org/?q=private')), '')
  assert.equal(
    locationHint(new URL('https://weather.com/'), 'temperatura en São Paulo'),
    'São Paulo',
  )
})

test('the comparison travels with the rule and survives the server creation request', () => {
  const source = encodeSource(web)
  const request = { items: [{ source, unit: '°C' }], minutes: 60 }
  assert.deepEqual(parseWanted(request).origins, [{ key: 'web', web }])
  assert.throws(() => parseWanted({ ...request, items: [{ source, unit: 'USD' }] }))
  const unchecked = temperature(bogota, false)
  assert.equal(encodeSource(unchecked), source.split('&check=')[0])
  assert.notEqual(
    rulePreimage({ key: 'web', web }, ''),
    rulePreimage({ key: 'web', web: unchecked }, ''),
  )
  assert.equal(
    referenceUrl(decodeSource(source)!),
    'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=4.6097&lon=-74.0817',
  )
})

test('the comparison cannot redirect to another host, change scale, field, or source mode', () => {
  const source = encodeSource(web)
  for (const invalid of [
    source.replace('api.open-meteo.com', 'example.org'),
    source.replace('4.6097', '120'),
    source.replace('divide=1', 'divide=10'),
    source.replace('path=current', 'path=wrong'),
    source + '&via=browser',
    source.replace('3c', '30c'),
  ])
    assert.equal(decodeSource(invalid), null)
})

test('an hourly reference is selected by observation time and leaves the primary value unchanged', async () => {
  const later = { time: now + 2700_000, value: 99 }
  const points = [later, point]
  const result = await compareTemperature(web, body, 15.9, now, async () => points)
  assert.equal(result.comparison.value, 14.4)
  assert.match(result.evidence, /Open-Meteo 15.9 °C .*MET Norway 14.4 °C/)
  assert.equal(points[0], later)
  await compareTemperature(web, body, 15.9, now, async () => [
    { time: now - 1800_000, value: 18.9 },
  ])
})

test('missing, stale, mislocated or disagreeing readings stop verification', async () => {
  const compare = (value: number, time = now, data = body) =>
    compareTemperature(web, data, 15.9, now, async () => [{ value, time }])
  await assert.rejects(compare(19), (e) => failureOf(e) === 'disagreement')
  await assert.rejects(compare(16, now - 1800_001), /far apart/)
  await assert.rejects(compare(16, now, body.replace('°C', '°F')), /°C/)
  await assert.rejects(compare(16, now, body.replace('4.67', '51.22')), /another location/)
  await assert.rejects(
    compareTemperature(web, body, 15.9, now + 3600_000, async () => [point]),
    /far apart/,
  )
  await assert.rejects(
    compareTemperature(web, body, 15.9, now, async () => []),
    /far apart/,
  )
  await assert.rejects(
    compareTemperature(web, body, 15.9, now, async () => {
      throw new Refusal('no response')
    }),
    /no response/,
  )
})

test('the reference needs fresh model metadata, matching coordinates and Celsius units', () => {
  const met = JSON.stringify({
    geometry: { coordinates: [bogota.lon, bogota.lat] },
    properties: {
      meta: { units: { air_temperature: 'celsius' }, updated_at: new Date(now).toISOString() },
      timeseries: [
        {
          time: new Date(point.time).toISOString(),
          data: { instant: { details: { air_temperature: point.value } } },
        },
      ],
    },
  })
  const url = referenceUrl(web)!
  assert.deepEqual(forecast(met, url, now), [point])
  assert.throws(() => forecast(met.replace('celsius', 'fahrenheit'), url, now))
  assert.throws(() => forecast(met.replace('4.6097', '0'), url, now))
  assert.throws(() => forecast(met, url, now + 24 * 3600_000))
})

test('football scores follow the match ID and final result type, including zero and reordered rows', () => {
  const row = {
    matchID: 88,
    matchIsFinished: true,
    matchDateTimeUTC: '2026-12-19T12:00:00Z',
    team1: { shortName: 'Home' },
    team2: { shortName: 'Away' },
    matchResults: [
      { resultTypeID: 1, pointsTeam1: 1, pointsTeam2: 0 },
      { resultTypeID: 2, pointsTeam1: 3, pointsTeam2: 0 },
    ],
  }
  const [match] = scores([row])
  assert.deepEqual(match.score, [3, 0])
  assert.equal(goals(match, 0).url, 'https://api.openligadb.de/getmatchdata/88')
  row.matchResults.reverse()
  for (const team of [0, 1] as const)
    assert.equal(
      pick(JSON.stringify(row), 'application/json', goals(match, team)).value,
      match.score[team],
    )
  assert.deepEqual(scores([{ ...row, matchIsFinished: false }]), [])
  row.matchResults.push(row.matchResults[0])
  assert.deepEqual(scores([row]), [])
  assert.throws(() => pick(JSON.stringify(row), 'application/json', goals(match, 0)))
})

test('discovery accepts a city and a supported competition, never arbitrary destinations', async () => {
  await assert.rejects(places('https://example.org/', 'es'), /city/)
  await assert.rejects(matches('../other'), /competition/)
})
