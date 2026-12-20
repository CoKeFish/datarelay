import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { sameProgram } from '../src/same-program.ts'
import { keys } from '../src/sources.ts'
import { makeTemplate, parseTemplate, precision, units } from '../src/template.ts'
import {
  checkQuote,
  describe,
  inspectFeed,
  installContracts,
  installFeeds,
  matchManifest,
  publishReadings,
} from './project.mjs'
import { assertTestnet, identity, save, server, sha, stringify } from './stellar.mjs'

const [mode, ...args] = process.argv.slice(2)
const publishedOnly = mode === 'verify' && args[0] === '--published'
const [arg, ...rest] = publishedOnly ? args.slice(1) : args
const load = (path) => JSON.parse(readFileSync(path, 'utf8'))
const readTemplate = () => parseTemplate(load(arg ?? 'contracts/templates/bridge.json'))

function init() {
  assert(
    arg && rest.length && rest.every((k) => keys.includes(k)),
    'Use oracle:init -- project ' + keys.join(' '),
  )
  const template = parseTemplate(makeTemplate(arg, rest))
  const path = 'contracts/templates/' + template.project + '.json'
  writeFileSync(path, stringify(template), { flag: 'wx' })
  console.log('Created', path)
}
function plan() {
  const { project, freight, feeds } = readTemplate()
  console.log('Testnet', project, freight ? 'registry + freight' : 'registry only')
  console.table(feeds.map((f) => ({ ...f, decimals: precision(f.source), unit: units[f.source] })))
}
async function setup() {
  await assertTestnet()
  for (const role of ['owner', 'publisher']) console.log(role, (await identity(role, true)).address)
}

/** The local manifest wins. A clean machine verifies the public snapshot instead. */
function openManifest(project, verify) {
  const local = '.stellar/deployments/' + project + '.json'
  const isSnapshot = verify && (publishedOnly || !existsSync(local))
  const path = isSnapshot ? 'contracts/deployments/' + project + '.json' : local
  const prior = existsSync(path) ? load(path) : undefined
  assert(prior || !verify, 'Missing deployment manifest at ' + path)
  return { path, prior, isSnapshot }
}
function nextState(prior, identityFields, feeds) {
  for (const [key, value] of Object.entries(prior ? identityFields : {}))
    assert.deepEqual(
      prior[key],
      value,
      'Different ' + key + ' in local manifest. Use a new project.',
    )
  for (const name of Object.keys(prior?.fields ?? {}))
    assert(
      feeds.some((f) => f.name === name),
      'Deployment cannot silently remove ' + name,
    )
  return {
    ...identityFields,
    transactions: prior?.transactions ?? [],
    fields: prior?.fields ?? {},
  }
}

/** Deploy, publish and verify share one path. Only the allowed writes differ. */
async function run() {
  const template = readTemplate()
  await assertTestnet()
  const deploy = mode === 'deploy'
  const verify = mode === 'verify'
  const { path, prior, isSnapshot } = openManifest(template.project, verify)
  const owner = verify ? { address: prior.owner } : await identity('owner')
  const publisher = verify ? { address: prior.publisher } : await identity('publisher')
  const project = describe(template, owner.address, publisher.address)
  // Check the installed bytes against the manifest before comparing the local artifact.
  if (verify)
    for (const part of [project.registry, project.consumer].filter(Boolean)) {
      assert.equal(
        prior.contracts?.[part.name]?.id,
        part.id,
        `Different ${part.name} address in ${path}. ` +
          (isSnapshot
            ? 'Check the project and owner.'
            : 'Use --published to check the public deployment.'),
      )
      const published = prior.contracts?.[part.name]?.wasm
      assert(published, `Missing ${part.name} WASM hash in the deployment manifest.`)
      if (published === part.hash) {
        console.log(part.name, 'local build matches manifest byte for byte.', published)
        continue
      }
      const onNetwork = await server.getContractWasmByContractId(part.id)
      assert.equal(sha(onNetwork), published, `Unexpected deployed WASM at ${part.id}`)
      const compared = sameProgram(part.wasm, onNetwork)
      assert(
        compared.same,
        `${part.name}: could not confirm equivalence with the published program. ${compared.why ?? ''}`,
      )
      console.log(
        `${part.name}: this build is ${part.hash.slice(0, 12)} and the published one is ${published.slice(0, 12)}.`,
        `Function comparison passed. ${compared.moved} of ${compared.functions} functions moved.`,
      )
      part.publishedHash = published
      project.contracts[part.name].wasm = published
    }
  const state = nextState(
    prior,
    {
      schema: 1,
      network: 'testnet',
      project: template.project,
      owner: owner.address,
      publisher: publisher.address,
      contracts: project.contracts,
    },
    template.feeds,
  )
  let writes = 0
  const record = (tx) => {
    state.transactions.push(tx)
    writes++
    save(path, state)
  }

  await installContracts(project, owner, deploy, record)
  const feeds = await installFeeds(project, owner, deploy, record)
  const outdated = feeds.filter((f) => mode === 'publish' || (deploy && f.feed.seq === 0n))
  const captures = await publishReadings(project, outdated, publisher, record)

  const latestByName = new Map()
  for (const entry of feeds) {
    const { name } = entry.spec
    const recorded = state.fields[name]
    const { field, latest } = await inspectFeed(project, entry, captures.get(name), recorded)
    if (verify) await matchManifest(project, field, recorded, isSnapshot)
    state.fields[name] = field
    latestByName.set(name, latest)
    console.log(
      `${name} #${field.id} seq ${field.seq} ${field.value} ${field.unit} scale ${field.decimals}`,
      latest ? 'current' : 'stale',
    )
  }
  await checkQuote(project, latestByName, publisher.address)
  if (!verify) save(path, state)
  console.log('Verified', template.project, 'on Stellar Testnet.', writes, 'writes.', path)
}

const modes = { init, plan, setup, deploy: run, publish: run, verify: run }
async function main() {
  assert(Object.hasOwn(modes, mode ?? ''), 'Expected ' + Object.keys(modes).join(', ') + '.')
  assert(mode === 'init' || !rest.length, 'Expected at most one template path.')
  await modes[mode]()
}
main().catch((err) => {
  console.error(err.message ?? String(err))
  process.exitCode = 1
})
