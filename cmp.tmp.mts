import { readFileSync } from 'node:fs'
import { pick } from './server/page.ts'
import { decodeSource } from './src/recipe.ts'
const [C, A, D] = process.argv.slice(2); const a = JSON.parse(readFileSync(A, 'utf8')), d = JSON.parse(readFileSync(D, 'utf8'))
const pages = JSON.parse(readFileSync(C + '/index.json', 'utf8')) as any[]
let gone = 0, changed = 0, plus = 0; const bad: string[] = [], out: string[] = [], added: string[] = []
for (const p of pages) { const now = new Map(d[p.url].map((x: any) => [x[0], x])), old = new Map(a[p.url].map((x: any) => [x[0], x])); let raw: string | undefined, n = 0
  for (const [k, x] of old as any) { const y = now.get(k) as any; if (!k) continue
    if (!y) { gone++; out.push(x[1] + ' | ' + x[2].slice(0, 70)); if (n++ < 60) { raw ??= readFileSync(C + '/' + p.file, 'utf8'); try { const r = pick(raw, p.contentType, decodeSource(k)!); if (r.value !== x[1]) bad.push(k) } catch (e) { bad.push(String(e) + ' ' + x[2]) } } }
    else if (y[1] !== x[1] || y[3] !== x[3]) changed++ }
  for (const [k, y] of now as any) if (!old.has(k)) { plus++; added.push(new URL(p.url).hostname + ' · ' + y[1] + ' ' + y[3] + ' | ' + y[2].slice(-70) + ' || ' + y[4].slice(0, 130)) } }
console.log({ ocultos: gone, conOtroValor: changed, nuevos: plus, recetasViejasRotas: bad.length }, bad.slice(0, 5))
const some = (l: string[], n: number) => l.filter((_, i) => i % Math.ceil(l.length / n) === 0).join('\n')
console.log('-- ocultos\n' + some(out, 22) + '\n-- nuevos\n' + some(added, 34))
