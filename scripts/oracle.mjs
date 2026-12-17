import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { extract } from '../server/extract.ts'
import { keys, sources } from '../src/sources.ts'
import { units, precision, parseTemplate, makeTemplate } from '../src/template.ts'
import {
  server,
  passphrase,
  identity,
  instance,
  token,
  install,
  submit,
  query,
  sha,
  hex,
  save,
  stringify,
} from './stellar.mjs'

const [mode, arg, ...rest] = process.argv.slice(2)
const load = (path) => JSON.parse(readFileSync(path, 'utf8'))
const day = (iso) => (iso ? Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400000) : 0)
const toRecord = (rule) => ({ ...rule, rule_hash: hex(rule.rule_hash) })
const toInt = (n, digits) => {
  const v = Math.round(n * 10 ** digits)
  assert(Number.isSafeInteger(v) && v / 10 ** digits === n, 'Precision mismatch for ' + n)
  return BigInt(v)
}
const parserSha = sha(readFileSync('server/extract.ts', 'utf8').replaceAll('\r\n', '\n'))
function specFor(f, publisher) {
  const definition = {
    source: sources[f.source].url,
    category: f.source,
    unit: units[f.source],
    decimals: precision(f.source),
  }
  const rule_hash = Buffer.from(sha(JSON.stringify({ ...definition, parserSha })), 'hex')
  return {
    name: f.name,
    rule: {
      ...definition,
      publisher,
      rule_hash,
      min: BigInt(f.min),
      max: BigInt(f.max),
      max_age: BigInt(f.maxAgeSeconds),
      max_delta: BigInt(f.maxDelta),
    },
  }
}
async function checkFeed(registry, owner, spec) {
  const id = await query(owner, registry.call('feed_id', { owner, name: spec.name }))
  if (id == null) return null
  const f = await query(owner, registry.call('get_feed', { id }))
  assert.equal(f.owner, owner)
  assert.deepEqual(
    toRecord(f.rule),
    toRecord(spec.rule),
    'Template conflict for ' + spec.name + '. Review the on-chain rule or choose a new name.',
  )
  return { id, feed: f, spec }
}
async function main() {
  if (mode === 'init') {
    assert(
      arg && rest.length && rest.every((k) => keys.includes(k)),
      'Use oracle:init -- project ' + keys.join(' '),
    )
    const config = parseTemplate(makeTemplate(arg, rest))
    const path = 'contracts/templates/' + config.project + '.json'
    writeFileSync(path, stringify(config), { flag: 'wx' })
    console.log('Created', path)
    return
  }
  assert(
    ['setup', 'plan', 'deploy', 'publish', 'verify'].includes(mode) && !rest.length,
    'Expected setup, plan, deploy, publish or verify.',
  )
  const template = parseTemplate(load(arg ?? 'contracts/templates/bridge.json'))
  const { project, freight, feeds } = template
  const path = '.stellar/deployments/' + project + '.json'
  if (mode === 'plan') {
    console.log('Testnet', project, freight ? 'registry + freight' : 'registry only')
    console.table(
      feeds.map((f) => ({ ...f, decimals: precision(f.source), unit: units[f.source] })),
    )
    return
  }
  const network = await server.getNetwork()
  assert.equal(network.passphrase, passphrase)
  if (mode === 'setup') {
    for (const role of ['owner', 'publisher'])
      console.log(role, (await identity(role, true)).address)
    return
  }
  const deploy = mode === 'deploy',
    verify = mode === 'verify'
  const manifest = verify && !existsSync(path) ? 'contracts/deployments/' + project + '.json' : path
  const prior = existsSync(manifest) ? load(manifest) : undefined
  if (verify && !prior) throw Error('Missing deployment manifest. Run oracle:deploy first.')
  const owner = verify ? { address: prior.owner } : await identity('owner')
  const publisher = verify ? { address: prior.publisher } : await identity('publisher')
  assert.notEqual(owner.address, publisher.address)
  const registry = instance(project, 'registry', owner.address)
  const consumer = freight ? instance(project, 'freight', owner.address) : null
  const contracts = Object.fromEntries(
    [registry, consumer].filter(Boolean).map((c) => [c.name, { id: c.id, wasm: c.hash }]),
  )
  const state = {
    schema: 1,
    network: 'testnet',
    project,
    owner: owner.address,
    publisher: publisher.address,
    contracts,
    transactions: prior?.transactions ?? [],
    fields: prior?.fields ?? {},
  }
  if (prior) {
    for (const key of ['schema', 'network', 'project', 'owner', 'publisher', 'contracts'])
      assert.deepEqual(
        prior[key],
        state[key],
        'Different ' + key + ' in local manifest. Use a new project.',
      )
    for (const name of Object.keys(prior.fields))
      assert(
        feeds.some((f) => f.name === name),
        'Deployment cannot silently remove ' + name,
      )
  }
  let writes = 0
  const record = (tx) => {
    state.transactions.push(tx)
    writes++
    save(path, state)
  }
  const specs = feeds.map((f) => specFor(f, publisher.address))
  await install(registry, owner, { admin: owner.address }, deploy, record)
  const read = (fn, args) => query(owner.address, registry.call(fn, args))
  assert.equal(await read('admin'), owner.address, 'Unexpected registry administrator')
  assert.equal(await read('emergency'), false, 'Registry paused')
  if (consumer) {
    await install(consumer, owner, { registry: registry.id, token }, deploy, record)
    assert.deepEqual(await query(owner.address, consumer.call('settings')), {
      registry: registry.id,
      token,
    })
  }
  const inspect = () => Promise.all(specs.map((spec) => checkFeed(registry, owner.address, spec)))
  let installed = await inspect()
  if (installed.includes(null)) {
    assert(deploy, 'Missing feed. Run oracle:deploy first.')
    await submit(
      owner,
      registry.call('install_feeds', { owner: owner.address, specs }),
      'installFeeds',
      record,
    )
    installed = await inspect()
  }
  const updates = [],
    captures = new Map()
  for (const entry of installed) {
    assert(entry, 'Missing feed after installation')
    const { id, feed, spec } = entry
    assert(!feed.paused, spec.name + ' paused')
    if (!verify && (feed.seq === 0n || mode === 'publish')) {
      const c = await extract(spec.rule.category)
      assert(!c.sample && c.hash === sha(c.evidence), 'Expected a fresh publisher excerpt')
      const value = toInt(c.value, spec.rule.decimals)
      assert(value >= spec.rule.min && value <= spec.rule.max, spec.name + ' is out of range')
      const reading = {
        feed_id: id,
        version: feed.version,
        seq: feed.seq + 1n,
        value,
        observed_at: BigInt(Math.floor(c.time / 1000)),
        start_day: day(c.start),
        end_day: day(c.end),
        evidence: Buffer.from(c.hash, 'hex'),
      }
      updates.push(reading)
      captures.set(spec.name, { reading, excerpt: c.evidence })
    }
  }
  if (updates.length) {
    // A recent capture can be ahead of the last closed ledger by a few seconds.
    const latest = Math.max(...updates.map((r) => Number(r.observed_at)))
    for (let i = 0; i < 20; i++) {
      if (Number((await server.getLatestLedger()).closeTime) >= latest) break
      await wait(1000)
    }
    await submit(
      publisher,
      registry.call('publish_batch', { publisher: publisher.address, readings: updates }),
      'publish',
      record,
    )
  }
  const fresh = []
  for (const { id, spec } of installed) {
    const feed = await read('get_feed', { id })
    const [last, history] = await Promise.all([
      read('get_latest', { id }),
      read('get_history', { id, seq: feed.seq }),
    ])
    assert(
      history &&
        history.feed_id === id &&
        history.seq === feed.seq &&
        history.version === feed.version,
      'No observation for the active rule',
    )
    if (last) assert.deepEqual(last, history, 'Current value diverges from history')
    const capture = captures.get(spec.name)
    if (capture) {
      assert(last, 'Published observation is not eligible')
      assert.deepEqual(
        { ...last, evidence: hex(last.evidence) },
        { ...capture.reading, evidence: hex(capture.reading.evidence) },
      )
    }
    const previous = state.fields[spec.name]
    const excerpt =
      capture?.excerpt ??
      (previous?.evidence === hex(history.evidence) ? previous.excerpt : undefined)
    if (excerpt) assert.equal(sha(excerpt), hex(history.evidence))
    const field = {
      id,
      source: spec.rule.category,
      ruleHash: hex(spec.rule.rule_hash),
      version: feed.version,
      seq: feed.seq,
      value: history.value,
      decimals: spec.rule.decimals,
      unit: spec.rule.unit,
      observedAt: history.observed_at,
      startDay: history.start_day,
      endDay: history.end_day,
      evidence: hex(history.evidence),
      excerpt,
    }
    if (verify) {
      assert(previous, 'Missing field in deployment manifest')
      if (manifest !== path && feed.seq > BigInt(previous.seq)) {
        const archived = await read('get_history', { id, seq: BigInt(previous.seq) })
        assert(
          archived &&
            archived.feed_id === id &&
            archived.version === previous.version &&
            String(archived.seq) === previous.seq,
        )
        assert.equal(hex(archived.evidence), previous.evidence)
        assert.equal(sha(previous.excerpt), previous.evidence)
        assert.equal(String(archived.value), previous.value)
        assert.equal(String(archived.observed_at), previous.observedAt)
        assert.equal(archived.start_day, previous.startDay)
        assert.equal(archived.end_day, previous.endDay)
        for (const key of ['id', 'source', 'ruleHash', 'decimals', 'unit'])
          assert.equal(field[key], previous[key])
      } else
        assert.deepEqual(
          JSON.parse(stringify(field)),
          previous,
          'Manifest differs from current chain state',
        )
    }
    state.fields[spec.name] = field
    console.log(
      spec.name,
      '#' + id,
      'seq',
      String(feed.seq),
      String(history.value),
      spec.rule.unit,
      'scale',
      spec.rule.decimals,
      last ? 'current' : 'stale',
    )
    if (last && ['container', 'ltl'].includes(spec.rule.category)) fresh.push({ r: last, spec })
  }
  if (consumer && fresh.length) {
    const { r, spec } = fresh[0]
    const order = {
      id: 1n,
      payer: publisher.address,
      recipient: owner.address,
      feed_id: r.feed_id,
      version: r.version,
      seq: r.seq,
      rule_hash: spec.rule.rule_hash,
      category: spec.rule.category,
      service_day: r.start_day,
      base: 10000000000n,
      cap: 10000000000n,
      expires_at: r.observed_at + spec.rule.max_age,
      max_age: spec.rule.max_age,
    }
    const amount = await query(owner.address, consumer.call('quote', { order }))
    assert.equal(amount, (order.base * r.value) / 10000n)
    console.log('Consumer quote', String(amount), 'stroops (read only)')
  }
  if (!verify) save(path, state)
  console.log('Verified', project, 'on Stellar Testnet.', writes, 'writes.', manifest)
}
main().catch((err) => {
  console.error(err.message ?? String(err))
  process.exitCode = 1
})
