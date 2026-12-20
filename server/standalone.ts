// The whole site in one process, for any machine with Node. scripts/standalone.mjs bundles it.
import { mkdirSync, readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { configuredAuthor } from './models'
import type { Deposit } from './deposit'
import { escrowApi } from './escrow'
import { createHandler } from './handler'
import { parseKeys } from './keys'
import { fileNames } from './names'
import { securityHeaders } from './headers'
import { serviceKey, type KeyStore } from './key'
import { note } from './log'
import { browseWith } from './render'
declare const __PARSER_SHA__: string

const port = Number(process.env.PORT ?? 8080)
const dataDir = process.env.DATA_DIR ?? 'data'
/** Often enough for the shortest interval an owner can choose. */
const updateEvery = 5 * 60 * 1000
const keyFile = join(dataDir, 'service-key')
mkdirSync(dataDir, { recursive: true, mode: 0o700 })

const fileStore: KeyStore = {
  read: () =>
    readFile(keyFile, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return null
      throw error
    }),
  create: (secret) => writeFile(keyFile, secret, { flag: 'wx', mode: 0o600 }),
}
const page = readFileSync(join(__dirname, 'index.html'))
// Optional: a command that starts an agent, such as a Claude or Codex CLI.
const author = configuredAuthor()
// Optional: the address of server/browser.ts, for pages that draw their numbers with scripts.
const browse = browseWith(process.env.DATARELAY_BROWSER)
// Optional: keys for the APIs that ask for one. A mistake stops the start and names the entry.
const apiKeys = parseKeys(process.env.DATARELAY_KEYS)
// Optional: a key at Trustless Work. With it, anyone can deposit the cost of an oracle's updates.
const escrows = escrowApi(process.env.TRUSTLESS_WORK_KEY, process.env.TRUSTLESS_WORK_API)
const depositFile = join(dataDir, 'deposits.json')
const depositStore = {
  read: () =>
    readFile(depositFile, 'utf8').then(
      (text) => JSON.parse(text) as Deposit[],
      (error) => {
        if (error.code === 'ENOENT') return []
        throw error
      },
    ),
  write: (all: Deposit[]) => writeFile(depositFile, JSON.stringify(all, null, 1), { mode: 0o600 }),
}
// What each page calls the table cells that were read, so a restart keeps their names.
const nameStore = fileNames(join(dataDir, 'names.json'))
const api = createHandler(
  __PARSER_SHA__,
  () => serviceKey(fileStore),
  author,
  browse,
  apiKeys,
  escrows && { api: escrows, store: depositStore },
  nameStore,
  fileNames(join(dataDir, 'last-publications.json')),
  fileNames(join(dataDir, 'given-names.json')),
)

const server = createServer((req, res) => {
  for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value)
  // Not `new URL`: it throws on an address such as "//", and that would stop the process.
  const [pathname] = (req.url ?? '/').split('?')
  if (pathname.startsWith('/api/')) return void api(req, res)
  res.statusCode = pathname === '/' ? 200 : 404
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.end(pathname === '/' ? page : 'Not found')
})

/** Ask for the public list after every round, so no visitor waits while it is gathered. */
const warm = () => fetch(`http://127.0.0.1:${port}/api/directory`).catch(() => undefined)
async function update() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/tick`, { method: 'POST' })
    console.log(new Date().toISOString(), response.status, await response.text())
  } catch (error) {
    note('round', error)
  }
  await warm()
}
server.listen(port, () => {
  console.log('Listening on', port)
  void warm()
  void update()
  setInterval(update, updateEvery)
})
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => server.close(() => process.exit(0)))
