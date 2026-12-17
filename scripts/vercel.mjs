// Packs the built page and its API for `vercel deploy --prebuilt`, so the host needs no Rust.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { parserSha } from '../server/parser.ts'

const out = '.vercel/output'
const fn = out + '/functions/api.func'
const json = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2))

rmSync(out, { recursive: true, force: true })
mkdirSync(fn, { recursive: true })
mkdirSync(out + '/static')
cpSync('dist/index.html', out + '/static/index.html')
await build({
  entryPoints: ['server/vercel.ts'],
  outfile: fn + '/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  define: { __PARSER_SHA__: JSON.stringify(parserSha) },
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
    {
      src: '/(.*)',
      headers: {
        'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
      continue: true,
    },
    { src: '/api/(.*)', dest: '/api?path=$1' },
    { handle: 'filesystem' },
  ],
})
console.log('Packed', out)
