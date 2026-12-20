import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { findNumbers } from './server/page.ts'
import { encodeSource } from './src/recipe.ts'
const [C, out, extra] = process.argv.slice(2)
const pages = JSON.parse(readFileSync(C + '/index.json', 'utf8')) as any[]
const all: any = {}; const t = Date.now()
for (const p of pages) { if (!p.file) continue
  const f = findNumbers(readFileSync(C + '/' + p.file, 'utf8'), p.type ?? p.contentType ?? 'text/html', undefined, new URL(p.url).hostname)
  all[p.url] = f.candidates.map((c) => { let s = ''; try { s = encodeSource({ url: p.url, locator: c.locator, decimal: f.decimal, divide: 1 }) } catch {}; return [s, c.value, c.label, c.unit, c.evidence] }) }
writeFileSync(out, JSON.stringify(all)); console.log(Object.keys(all).length, 'páginas', Object.values(all).flat().length, 'números', Date.now() - t, 'ms')
