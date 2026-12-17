// Packs the built page and its API for `vercel deploy --prebuilt`, so the host needs no Rust.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { securityHeaders } from '../server/headers.ts'
import { bundle } from './bundle.mjs'

const out = '.vercel/output'
const fn = out + '/functions/api.func'
const json = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2))

rmSync(out, { recursive: true, force: true })
mkdirSync(fn, { recursive: true })
mkdirSync(out + '/static')
cpSync('dist/index.html', out + '/static/index.html')
await bundle('server/vercel.ts', fn + '/index.js', {
  footer: { js: 'module.exports = module.exports.default' },
})
json(fn + '/package.json', { type: 'commonjs' })
json(fn + '/.vc-config.json', {
  runtime: 'nodejs22.x',
  handler: 'index.js',
  launcherType: 'Nodejs',
  maxDuration: 60,
})
json(out + '/config.json', {
  version: 3,
  routes: [
    { src: '/(.*)', headers: securityHeaders, continue: true },
    { src: '/api/(.*)', dest: '/api?path=$1' },
    { handle: 'filesystem' },
  ],
})
console.log('Packed', out)
