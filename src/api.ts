import type { Reading } from './sources'

export const apiExample = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP'
const exampleBody = {
  base: 'USD',
  amount: 1,
  date: '2026-12-16',
  rates: { EUR: 0.93423, GBP: 0.78368 },
}
export type ApiField = { url: string; path: string[]; type: 'number' | 'string'; unit: string }
export type Snapshot = { body: unknown; time: number; sample: boolean }
export type Candidate = { api: ApiField; value: number }
export function endpoint(input: string) {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw Error('Enter a full HTTPS API URL.')
  }
  const host = url.hostname.replace(/\.$/, '')
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.hash ||
    url.href.length > 1024 ||
    !host.includes('.') ||
    host.includes(':') ||
    /^[\d.]+$|\.(localhost|test|invalid|local|lan|internal|home|arpa|onion)$/i.test(host)
  ) {
    throw Error('Use a public HTTPS domain with no port or fragment.')
  }
  if (
    url.username ||
    url.password ||
    [...url.searchParams.keys()].some((k) =>
      /key|token|password|secret|auth|signature|^sig$/i.test(k),
    )
  ) {
    throw Error('Use a public endpoint without API keys or credentials.')
  }
  return url.href
}
export const pathText = (path: string[]) =>
  path.reduce(
    (out, k) => out + (/^[a-zA-Z_$][\w$]*$/.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']'),
    '$',
  )
function numeric(x: unknown) {
  if (
    typeof x !== 'number' &&
    !(typeof x === 'string' && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(x) && x.length <= 60)
  )
    return
  const value = Number(x)
  if (
    !Number.isFinite(value) ||
    Math.abs(value) > 9_000_000_000 ||
    Number(value.toFixed(6)) !== value
  )
    return
  return value
}
export function discover(url: string, body: unknown) {
  const fields: Candidate[] = []
  function visit(x: unknown, path: string[]) {
    if (path.length > 12 || fields.length >= 100) return
    const value = numeric(x)
    if (value !== undefined) {
      fields.push({
        api: { url, path, type: typeof x === 'string' ? 'string' : 'number', unit: '' },
        value,
      })
    } else if (x && typeof x === 'object') {
      for (const [k, child] of Object.entries(x)) {
        if (fields.length >= 100) break
        if (k.length <= 80) visit(child, [...path, k])
      }
    }
  }
  visit(body, [])
  return fields
}
export async function extractField(api: ApiField, snapshot: Snapshot): Promise<Reading> {
  let x = snapshot.body
  for (const part of api.path) {
    if (
      !x ||
      typeof x !== 'object' ||
      !Object.hasOwn(x, part) ||
      (Array.isArray(x) && part === 'length')
    )
      throw Error('JSON field missing. Last reading retained.')
    x = (x as Record<string, unknown>)[part]
  }
  const value = numeric(x)
  if (value === undefined || typeof x !== api.type)
    throw Error('JSON field changed type or precision. Reading withheld.')
  const evidence = pathText(api.path) + ' = ' + JSON.stringify(x)
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(evidence))
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
  return { time: snapshot.time, sample: snapshot.sample, value, evidence, hash }
}
// Custom endpoints are contacted by the browser only. No proxy, redirects or cookies.
async function request(url: string): Promise<Snapshot> {
  let response: Response
  try {
    response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw Error('Cannot reach this API. Check your network, CORS permissions and redirects.')
  }
  if (!response.ok || !response.body) throw Error('API returned HTTP ' + response.status + '.')
  if (!/^application\/(?:[\w.-]+\+)?json\b/i.test(response.headers.get('content-type') || ''))
    throw Error('Expected a JSON API response. For web pages, choose a preset.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0,
    raw = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > 1_000_000) {
      await reader.cancel()
      throw Error('Choose a smaller JSON response (1 MB maximum).')
    }
    raw += decoder.decode(value, { stream: true })
  }
  try {
    return { body: JSON.parse(raw + decoder.decode()), time: Date.now(), sample: false }
  } catch {
    throw Error('Invalid JSON response.')
  }
}
const pending = new Map<string, Promise<Snapshot>>()
export function snapshot(input: string, sample = false): Promise<Snapshot> {
  const url = endpoint(input)
  if (sample) {
    if (url !== apiExample) throw Error('Only the FX example has an offline sample.')
    return Promise.resolve({ time: Date.now(), sample: true, body: exampleBody })
  }
  const current = pending.get(url)
  if (current) return current
  const fresh = request(url).finally(() => pending.delete(url))
  pending.set(url, fresh)
  return fresh
}
