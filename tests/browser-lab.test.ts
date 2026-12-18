import assert from 'node:assert/strict'
import { networkInterfaces } from 'node:os'
import test from 'node:test'
import { browserLab, contextProfile, type Profile } from '../server/browser-lab'
import { createReader } from '../server/read'
import { Refusal } from '../src/recipe'

const hosts = ['example.org', 'static.example.org']
const query = { url: 'https://example.org/item', shot: false }
const profiles = [
  { name: 'co', locale: 'es-CO', timezoneId: 'America/Bogota', width: 960, height: 720 },
  { name: 'br', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
]
const config = JSON.stringify({ hosts, profiles })
const getName = async (profile: Profile) => profile.name

test('browser profiles are opt-in and fail closed on invalid configuration', () => {
  assert.equal(browserLab(), undefined)
  assert.equal(browserLab('  '), undefined)
  for (const bad of [
    {},
    { hosts: [], profiles },
    { hosts: ['*.example.org'], profiles },
    { hosts: ['localhost'], profiles },
    { hosts: ['example.org/path'], profiles },
    { hosts, profiles: [] },
    { hosts, profiles: [profiles[0], profiles[0]] },
    ...[
      { address: '127.0.0.1' },
      { address: '1.2.3.999' },
      { locale: '!' },
      { timezoneId: 'Mars/Here' },
      { width: 759 },
      { height: 1201 },
      { name: 'foo\r\nbar' },
      { userAgent: 'personal browser' },
    ].map((options) => ({ hosts, profiles: [{ ...profiles[0], ...options }] })),
  ])
    assert.throws(() => browserLab(JSON.stringify(bad)))
})

test('the selected local address and Chromium settings travel together', async () => {
  const local = Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry?.family === 'IPv4' && !entry.internal)
  const lab = browserLab(
    JSON.stringify({ hosts, profiles: [{ ...profiles[0], address: local?.address }, profiles[1]] }),
  )!
  const first = await lab.run(query, async (profile) => profile)
  assert.equal(first.address, local?.address)
  assert.deepEqual(contextProfile(first, '125.0'), {
    userAgent: 'DataRelayLab/1.0 (co) Chromium/125.0',
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    viewport: { width: 960, height: 720 },
  })
  const second = await lab.run(query, async (profile) => profile)
  assert.equal(second.address, undefined)
  assert.deepEqual(second.viewport, { width: 1280, height: 800 })
  assert.equal(second.locale, 'pt-BR')
})

test('each host rotates independently and evidence uses the last successful profile', async () => {
  const lab = browserLab(config)!
  const photo = { ...query, shot: true }
  assert.equal(await lab.run(query, getName), 'co')
  assert.equal(await lab.run({ ...query, url: 'https://static.example.org/' }, getName), 'co')
  assert.equal(await lab.run(photo, getName), 'co')
  assert.equal(await lab.run(query, getName), 'br')
  assert.equal(await lab.run(photo, getName), 'br')
  assert.equal(await lab.run(query, getName), 'co')
})

test('an unlisted host is never visited and a refusal never triggers a profile change', async () => {
  const lab = browserLab(config)!
  const visits: string[] = []
  const reject = async (profile: Profile) => {
    visits.push(profile.name)
    throw new Refusal('429', 'blocked')
  }
  await assert.rejects(
    lab.run({ ...query, url: 'https://example.org.other.org/' }, reject),
    /outside/,
  )
  await assert.rejects(lab.run(query, reject), /429/)
  assert.deepEqual(visits, ['co'])
  assert.equal(await lab.run(query, getName), 'co')
})

test('a lab page can be inspected but its cached reading cannot reach the publisher', async () => {
  const reader = createReader(async () => ({
    html: '<p>Price 45</p>',
    data: [],
    marked: false,
    labProfile: 'co',
  }))
  const result = await reader.inspect(query.url, true)
  const web = {
    url: query.url,
    via: 'browser' as const,
    locator: result.candidates[0].locator,
    decimal: result.decimal,
    divide: 1,
    unit: 'USD',
  }
  assert.equal((await reader.readOrigin({ key: 'web', web })).value, 45)
  await assert.rejects(reader.readOrigin({ key: 'web', web }, 'publish'), /cannot be published/)
})
