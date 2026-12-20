// Packs the site for a machine of your own: `node build/server.cjs`.
import { cpSync, rmSync } from 'node:fs'
import { bundle } from './bundle.mjs'

rmSync('build', { recursive: true, force: true })
await bundle('server/standalone.ts', 'build/server.cjs')
// The browser comes from its own package, installed where it runs.
await bundle('server/browser.ts', 'build/browser.cjs', { external: ['playwright-core'] })
// So does the Codex CLI of the agent.
await bundle('server/agent.ts', 'build/agent.cjs')
cpSync('dist/index.html', 'build/index.html')
console.log('Packed build')
