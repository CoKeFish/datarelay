// Creates the Testnet key of the publishing service inside the hosting project.
// The secret goes straight to the host. It is never printed or written to disk.
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { Keypair } from '@stellar/stellar-sdk'

const site = 'https://datarelay-stellar.vercel.app'
const run = (command, input) => {
  // The commands are fixed text. A shell is needed to find vercel and npm on Windows.
  const stdio = [input ? 'pipe' : 'inherit', 'inherit', 'inherit']
  const { status } = spawnSync(command, { input, stdio, shell: true })
  assert.equal(status, 0, command + ' failed')
}

const keypair = Keypair.random()
run('vercel env add DATARELAY_SERVICE_SECRET production --sensitive', keypair.secret())
run('npm run site:deploy')
const response = await fetch(site + '/api/tick', { method: 'POST' })
console.log('Service', keypair.publicKey(), response.status, await response.text())
