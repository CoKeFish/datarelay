// Steps to install, publish and inspect a project described by a template.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { extract } from '../server/extract.ts'
import { definition, rulePreimage, toObservation } from '../src/rule.ts'
import { isFreight } from '../src/sources.ts'
import {
  hex,
  install,
  instance,
  ledgerReaches,
  query,
  sha,
  stringify,
  submit,
  token,
} from './stellar.mjs'

// vite.config.ts computes the same digest for rules published from the browser.
const parserSha = sha(readFileSync('server/extract.ts', 'utf8').replaceAll('\r\n', '\n'))
const toRecord = (rule) => ({ ...rule, rule_hash: hex(rule.rule_hash) })

function specFor(field, publisher) {
  const origin = { key: field.source }
  return {
    name: field.name,
    rule: {
      ...definition(origin),
      publisher,
      rule_hash: Buffer.from(sha(rulePreimage(origin, parserSha)), 'hex'),
      min: BigInt(field.min),
      max: BigInt(field.max),
      max_age: BigInt(field.maxAgeSeconds),
      max_delta: BigInt(field.maxDelta),
    },
  }
}

/** Addresses and rules of a project. Nothing is sent to the network. */
export function describe(template, owner, publisher) {
  assert.notEqual(owner, publisher)
  const { project, freight, feeds } = template
  const registry = instance(project, 'registry', owner)
  const consumer = freight ? instance(project, 'freight', owner) : null
  const contracts = [registry, consumer].filter(Boolean)
  return {
    owner,
    registry,
    consumer,
    specs: feeds.map((f) => specFor(f, publisher)),
    contracts: Object.fromEntries(contracts.map((c) => [c.name, { id: c.id, wasm: c.hash }])),
    read: (fn, args) => query(owner, registry.call(fn, args)),
  }
}

export async function installContracts(project, owner, deploy, record) {
  const { registry, consumer, read } = project
  await install(registry, owner, { admin: owner.address }, deploy, record)
  assert.equal(await read('admin'), owner.address, 'Unexpected registry administrator')
  assert.equal(await read('emergency'), false, 'Registry paused')
  if (!consumer) return
  const settings = { registry: registry.id, token }
  await install(consumer, owner, settings, deploy, record)
  assert.deepEqual(await query(owner.address, consumer.call('settings')), settings)
}

async function findFeed({ read, owner }, spec) {
  const id = await read('feed_id', { owner, name: spec.name })
  if (id == null) return null
  const feed = await read('get_feed', { id })
  assert.equal(feed.owner, owner)
  assert.deepEqual(
    toRecord(feed.rule),
    toRecord(spec.rule),
    'Template conflict for ' + spec.name + '. Review the on-chain rule or choose a new name.',
  )
  assert(!feed.paused, spec.name + ' paused')
  return { id, feed, spec }
}
export async function installFeeds(project, owner, deploy, record) {
  const { registry, specs } = project
  const find = () => Promise.all(specs.map((spec) => findFeed(project, spec)))
  const found = await find()
  if (!found.includes(null)) return found
  assert(deploy, 'Missing feed. Run oracle:deploy first.')
  const call = registry.call('install_feeds', { owner: owner.address, specs })
  await submit(owner, call, 'installFeeds', record)
  const installed = await find()
  assert(!installed.includes(null), 'Missing feed after installation')
  return installed
}

async function capture({ id, feed, spec }) {
  const { rule } = spec
  const c = await extract(rule.category)
  assert(!c.sample && c.hash === sha(c.evidence), 'Expected a fresh publisher excerpt')
  const observation = toObservation(c, rule.decimals)
  assert(
    observation.value >= rule.min && observation.value <= rule.max,
    spec.name + ' is out of range',
  )
  const reading = {
    ...observation,
    feed_id: id,
    version: feed.version,
    seq: feed.seq + 1n,
    evidence: Buffer.from(c.hash, 'hex'),
  }
  return { name: spec.name, reading, excerpt: c.evidence }
}
/** Read the public sources and publish them in one atomic batch. Returns the excerpts. */
export async function publishReadings({ registry }, entries, publisher, record) {
  if (!entries.length) return new Map()
  const captures = await Promise.all(entries.map(capture))
  const readings = captures.map((c) => c.reading)
  await ledgerReaches(Math.max(...readings.map((r) => Number(r.observed_at))))
  const call = registry.call('publish_batch', { publisher: publisher.address, readings })
  await submit(publisher, call, 'publish', record)
  return new Map(captures.map((c) => [c.name, c]))
}

const comparable = (reading) => ({ ...reading, evidence: hex(reading.evidence) })
/** Current chain state of one feed, checked against what was just published. */
export async function inspectFeed({ read }, { id, spec }, capture, previous) {
  const feed = await read('get_feed', { id })
  const [latest, stored] = await Promise.all([
    read('get_latest', { id }),
    read('get_history', { id, seq: feed.seq }),
  ])
  assert(
    stored && stored.feed_id === id && stored.seq === feed.seq && stored.version === feed.version,
    'No observation for the active rule',
  )
  if (latest) assert.deepEqual(latest, stored, 'Current value diverges from history')
  if (capture) {
    assert(latest, 'Published observation is not eligible')
    assert.deepEqual(comparable(latest), comparable(capture.reading))
  }
  const evidence = hex(stored.evidence)
  const excerpt =
    capture?.excerpt ?? (previous?.evidence === evidence ? previous.excerpt : undefined)
  if (excerpt) assert.equal(sha(excerpt), evidence)
  return {
    latest,
    field: {
      id,
      source: spec.rule.category,
      ruleHash: hex(spec.rule.rule_hash),
      version: feed.version,
      seq: feed.seq,
      value: stored.value,
      decimals: spec.rule.decimals,
      unit: spec.rule.unit,
      observedAt: stored.observed_at,
      startDay: stored.start_day,
      endDay: stored.end_day,
      evidence,
      excerpt,
    },
  }
}

/**
 * Compare chain state with a recorded manifest. Later publications supersede a
 * public snapshot, so there the recorded sequence is looked up in the history.
 */
export async function matchManifest({ read }, field, recorded, isSnapshot) {
  assert(recorded, 'Missing field in deployment manifest')
  if (!isSnapshot || field.seq <= BigInt(recorded.seq)) {
    const current = JSON.parse(stringify(field))
    return assert.deepEqual(current, recorded, 'Manifest differs from current chain state')
  }
  const archived = await read('get_history', { id: field.id, seq: BigInt(recorded.seq) })
  assert(archived, 'Recorded observation is missing')
  assert.equal(sha(recorded.excerpt), recorded.evidence)
  const actual = {
    ...field,
    id: archived.feed_id,
    version: archived.version,
    seq: archived.seq,
    value: archived.value,
    observedAt: archived.observed_at,
    startDay: archived.start_day,
    endDay: archived.end_day,
    evidence: hex(archived.evidence),
    excerpt: recorded.excerpt,
  }
  assert.deepEqual(JSON.parse(stringify(actual)), recorded)
}

/** Ask the consumer for a price without paying, when a freight rate is available. */
export async function checkQuote({ consumer, owner, specs }, latestByName, payer) {
  const spec = specs.find((s) => isFreight(s.rule.category) && latestByName.get(s.name))
  if (!consumer || !spec) return
  const reading = latestByName.get(spec.name)
  const base = 10000000000n
  const order = {
    ...orderFor(reading, spec.rule.rule_hash, spec.rule.category, payer, owner, base),
    id: 1n,
    expires_at: reading.observed_at + spec.rule.max_age,
    max_age: spec.rule.max_age,
  }
  const amount = await query(owner, consumer.call('quote', { order }))
  assert.equal(amount, (base * reading.value) / 10000n)
  console.log('Consumer quote', String(amount), 'stroops (read only)')
}
/** The part of an order that pins one reading of one rule. */
export function orderFor(reading, rule_hash, category, payer, recipient, base) {
  return {
    payer,
    recipient,
    feed_id: reading.feed_id,
    version: reading.version,
    seq: reading.seq,
    rule_hash,
    category,
    service_day: reading.start_day,
    base,
    cap: base,
  }
}
