// The pinned Linux build and the historical deployment have independent references.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const json = (name) => JSON.parse(readFileSync('contracts/' + name + '.json', 'utf8'))
const network = process.argv[2] === '--testnet'
assert(process.argv.length === 2 || (network && process.argv.length === 3))
const builds = json('build-hashes')
const reader = json('deployments/reader')
const deployed = {
  ...json('deployments/bridge').contracts,
  // The example reader was deployed from this very build, so all three hashes agree.
  reader: { id: reader.contract, wasm: reader.wasm },
}
const server = network
  ? new (await import('@stellar/stellar-sdk')).rpc.Server('https://soroban-testnet.stellar.org', {
      timeout: 25000,
    })
  : null
for (const name of ['registry', 'freight', 'reader']) {
  const { id, wasm } = deployed[name]
  const bytes = server
    ? await server.getContractWasmByContractId(id)
    : readFileSync(`contracts/target/reproducible/datarelay_${name}.wasm`)
  const actual = createHash('sha256').update(bytes).digest('hex')
  const expected = server ? wasm : builds[name]
  console.log(name, server ? id : 'Docker', actual)
  assert.equal(actual, expected, `Expected ${expected} for ${name}, got ${actual}`)
  if (!server)
    console.log(
      actual === wasm ? 'Identical to deployment record.' : 'Different from deployment record.',
    )
}
