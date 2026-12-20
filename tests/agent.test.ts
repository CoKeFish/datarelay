import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { test } from 'node:test'
import { httpAuthor } from '../server/models'

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  return port
}

test('the agent container answers through the CLI, with its tools off', async () => {
  // A stand-in for the CLI: it fails without the prompt, or when the shell was left on.
  const file = join(mkdtempSync(join(tmpdir(), 'codex-')), 'codex.cjs')
  writeFileSync(
    file,
    `let text = ''; process.stdin.on('data', (d) => (text += d)).on('end', () => {
      const args = process.argv.slice(2).join(' ')
      const safe = args.startsWith('exec ') && args.includes('--disable shell_tool') && args.includes('web_search="disabled"')
      if (!safe || text.includes('broken')) { console.error('refused'); process.exit(1) }
      if (text.includes('Site: www.tcmb.gov.tr')) console.log('[{"line": 0, "divide": 1, "unit": "TRY", "name": "US dollar"}]')
    })`,
  )
  const port = await freePort()
  const service = spawn(process.execPath, ['--import', 'tsx', 'server/agent.ts'], {
    env: { ...process.env, PORT: String(port), CODEX: `node ${file}` },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  try {
    await once(service.stdout, 'data')
    const author = httpAuthor(`http://127.0.0.1:${port}/`, 'codex')
    const line = {
      locator: { kind: 'json' as const, path: ['usd'] },
      label: 'USD',
      value: 51.2,
      evidence: '',
      unit: '',
    }
    const about = (context: string) => ({ site: 'www.tcmb.gov.tr', context })
    assert.deepEqual(await author.describe([line], about('rates'), 'en'), [
      { divide: 1, unit: 'TRY', name: 'US dollar' },
    ])
    await assert.rejects(author.describe([line], about('broken'), 'en'), /502/)
  } finally {
    service.kill()
  }
})
test('the model endpoint uses HTTPS unless it is this computer or a container beside it', () => {
  for (const url of ['https://api.example.com/v1', 'http://127.0.0.1:1', 'http://agent:8091'])
    assert.doesNotThrow(() => httpAuthor(url, 'm'), url)
  for (const url of [
    'http://api.example.com/v1',
    'http://10.0.0.4:1',
    'http://[::1]:1',
    'ftp://agent',
  ])
    assert.throws(() => httpAuthor(url, 'm'), /HTTPS/, url)
})
