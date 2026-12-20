// The parallel deployment uses the pinned build. The live app keeps the historical pair.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const json = (name) => JSON.parse(readFileSync('contracts/' + name + '.json', 'utf8'))
const parallel = process.argv[2] === '--parallel'
const network = process.argv[2] === '--testnet' || parallel
assert(process.argv.length === 2 || (network && process.argv.length === 3))
const builds = json('build-hashes')
const reader = json('deployments/reader')
const reference = json('deployments/reproducible')
assert.equal(reference.network, 'Testnet')
const deployed = {
  ...(parallel || !network ? reference : json('deployments/bridge')).contracts,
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
  if (!network || parallel)
    assert.equal(wasm, builds[name], name + ' deployment differs from pinned build')
  const bytes = server
    ? await server.getContractWasmByContractId(id)
    : readFileSync(`contracts/target/reproducible/datarelay_${name}.wasm`)
  const actual = createHash('sha256').update(bytes).digest('hex')
  const expected = server ? wasm : builds[name]
  console.log(name, server ? id : 'Docker', actual)
  assert.equal(actual, expected, `Expected ${expected} for ${name}, got ${actual}`)
  if (parallel && name !== 'reader') {
    const local = readFileSync(`contracts/target/reproducible/datarelay_${name}.wasm`)
    assert(local.equals(Buffer.from(bytes)), name + ' differs from the installed Testnet bytes')
  }
}
