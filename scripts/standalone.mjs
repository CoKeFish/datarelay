// Packs the site for a machine of your own: `node build/server.cjs`.
import { cpSync, rmSync } from 'node:fs'
import { bundle } from './bundle.mjs'

rmSync('build', { recursive: true, force: true })
await bundle('server/standalone.ts', 'build/server.cjs')
cpSync('dist/index.html', 'build/index.html')
console.log('Packed build')
