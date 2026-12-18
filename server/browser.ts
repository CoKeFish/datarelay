// Opens pages in a real browser, for the pages that draw their numbers with scripts.
// It runs apart from the site, holds no key, and reaches the internet only through its gate.
// scripts/standalone.mjs bundles it, and deploy/browser.Dockerfile runs it.
import { createServer } from 'node:http'
import { chromium, type Browser, type BrowserContext, type Response } from 'playwright-core'
import { publicUrl, Refusal, type PageData, type Spot } from '../src/recipe'
import { browserLab, contextProfile, type Profile } from './browser-lab'
import { startGate } from './gate'
import { findNumbers } from './page'

const port = Number(process.env.PORT ?? 8090)
// Only a container needs to answer other machines.
const host = process.env.HOST ?? '127.0.0.1'
const maxHtml = 2_000_000
const maxData = 2_000_000
/** Data addresses kept from one page. */
const maxAddresses = 12
const maxWaiting = 6
const loadWait = 15_000
const quietWait = 7_000
/** How long to wait for the words a recipe looks for, on a page whose data arrives late. */
const appearWait = 15_000
const totalWait = 40_000
/** Answers that mean the site does not want this reader, not that it is down. */
const refusals = new Set([401, 403, 407, 429, 451])
const heavy = new Set(['image', 'media', 'font'])
const view = { width: 1280, height: 800 }
/** The part of the screen kept in a picture: enough to see the row and the heading. */
const cut = { width: 760, height: 400 }
type Box = { x: number; y: number; width: number; height: number }
/** The cut around a framed number, with more room to its left, where labels are. */
function around(box: Box, viewport: typeof view) {
  const within = (start: number, size: number, limit: number) =>
    Math.min(Math.max(0, Math.round(start)), limit - size)
  return {
    x: within(box.x + box.width / 2 - cut.width * 0.68, cut.width, viewport.width),
    y: within(box.y + box.height / 2 - cut.height / 2, cut.height, viewport.height),
    ...cut,
  }
}

/** Runs inside the page: its text and tables, without scripts, styles or images. */
function strip() {
  const copy = document.documentElement.cloneNode(true) as HTMLElement
  const noise = 'script,style,svg,noscript,template,link,iframe,canvas,img,picture,video,audio'
  for (const element of copy.querySelectorAll(noise)) element.remove()
  const kept = new Set(['lang', 'colspan', 'rowspan'])
  for (const element of [copy, ...copy.querySelectorAll('*')])
    for (const { name } of [...element.attributes])
      if (!kept.has(name)) element.removeAttribute(name)
  return '<!doctype html>' + copy.outerHTML
}

/**
 * Runs inside the page: finds the number by its text and the words before it, frames it
 * and says where it is on the screen.
 */
function frame({ before, text }: Spot) {
  const squash = (words: string) => words.replace(/\s+/g, '')
  const lead = squash(before)
  let range: Range | undefined
  let seen = ''
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node && !range; node = walker.nextNode()) {
    const raw = node.nodeValue ?? ''
    if (node.parentElement?.closest('script,style,noscript,template')) continue
    for (let at = raw.indexOf(text); at >= 0 && !range; at = raw.indexOf(text, at + 1)) {
      if (lead && !squash(seen + raw.slice(0, at)).endsWith(lead)) continue
      range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + text.length)
    }
    seen = (seen + raw).slice(-600)
  }
  if (!range) {
    // The text of a cell can be spread over several elements.
    const holders = [...document.querySelectorAll('td,th,dd,li,p,span,div,strong,b')]
    const same = holders.filter((element) => squash(element.textContent ?? '') === squash(text))
    const inner = same.filter((element) => !same.some((x) => x !== element && element.contains(x)))
    const prior = (element: Element) => {
      const upTo = document.createRange()
      upTo.setStart(document.body, 0)
      upTo.setEndBefore(element)
      return squash(upTo.toString().slice(-600))
    }
    const holder = inner.slice(0, 50).find((x) => !lead || prior(x).endsWith(lead)) ?? inner[0]
    if (!holder) return
    range = document.createRange()
    range.selectNodeContents(holder)
  }
  const start = range.startContainer
  const element = start instanceof Element ? start : start.parentElement
  element?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const box = range.getBoundingClientRect()
  if (!box.width || !box.height) return
  const pad = 6
  const line = 3
  const ring = document.createElement('div')
  ring.style.cssText =
    'position:fixed;z-index:2147483647;pointer-events:none;box-sizing:content-box;' +
    `left:${box.left - pad - line}px;top:${box.top - pad - line}px;` +
    `width:${box.width + 2 * pad}px;height:${box.height + 2 * pad}px;` +
    `border:${line}px solid #5132e8;border-radius:8px;box-shadow:0 0 0 9999px rgba(20,16,40,.3)`
  document.body.append(ring)
  return { x: box.x, y: box.y, width: box.width, height: box.height }
}

/** An address the owner could store as a source: public HTTPS, a plain GET and JSON. */
function storable(response: Response) {
  const request = response.request()
  if (request.method() !== 'GET' || response.status() !== 200) return false
  if (!['xhr', 'fetch'].includes(request.resourceType())) return false
  if (!/json/i.test(response.headers()['content-type'] ?? '')) return false
  try {
    return publicUrl(response.url()) === response.url()
  } catch {
    return false
  }
}
async function numbersIn(response: Response): Promise<PageData | undefined> {
  const body = await response.text().catch(() => '')
  if (!body || body.length > maxData) return
  const numbers = findNumbers(body, 'application/json').candidates.length
  return numbers ? { url: response.url(), numbers } : undefined
}

type Query = { url: string; mark?: Spot; shot: boolean; expect?: string }
async function open(context: BrowserContext, { url, mark, shot, expect }: Query) {
  const page = await context.newPage()
  // A page may not open others.
  context.on('page', (other) => void other.close().catch(() => {}))
  const loaded = new Map<string, Promise<PageData | undefined>>()
  // Chromium can reject goto() for a refusal with an empty response body.
  let refusedStatus: number | undefined
  page.on('response', (response) => {
    if (
      refusals.has(response.status()) &&
      response.request().isNavigationRequest() &&
      response.frame() === page.mainFrame()
    )
      refusedStatus = response.status()
    if (loaded.size < maxAddresses && !loaded.has(response.url()) && storable(response))
      loaded.set(response.url(), numbersIn(response))
  })
  // Without a picture to take, pictures and fonts are only weight.
  if (!shot)
    await page.route('**/*', (route) =>
      heavy.has(route.request().resourceType()) ? route.abort() : route.continue(),
    )
  const answer = await page
    .goto(url, { waitUntil: 'domcontentloaded', timeout: loadWait })
    .catch((error) => {
      if (!refusedStatus) throw error
      return null
    })
  const status = answer?.status() ?? refusedStatus ?? 0
  if (refusals.has(status))
    throw new Refusal(`The site refused the request with status ${status}.`, 'blocked')
  if (!answer || status >= 400)
    throw new Refusal(`The address answered with status ${status}.`, 'unreachable')
  // The data arrives after the page. A page that never goes quiet is read as it is.
  await page.waitForLoadState('networkidle', { timeout: quietWait }).catch(() => {})
  // A table can fill after the page looks quiet, or the page may never go quiet. A reading
  // knows the words next to its number, so wait for them. Without them the page is read as it is.
  if (expect)
    await page
      .waitForFunction(
        (words) => (document.body?.textContent ?? '').replace(/\s+/g, ' ').includes(words),
        expect,
        { timeout: appearWait, polling: 300 },
      )
      .catch(() => {})
  const html = await page.evaluate(strip)
  if (html.length > maxHtml) throw new Refusal('The page is larger than 2 MB.')
  const box = mark ? await page.evaluate(frame, mark) : undefined
  const clip = box ? around(box, page.viewportSize() ?? view) : undefined
  const picture = shot ? await page.screenshot({ type: 'jpeg', quality: 72, clip }) : undefined
  const data = (await Promise.all(loaded.values())).filter((found) => found !== undefined)
  data.sort((a, b) => b.numbers - a.numbers)
  return { html, data, marked: Boolean(box), shot: picture?.toString('base64') }
}

async function main() {
  const lab = browserLab(process.env.BROWSER_LAB)
  const gate = await startGate(undefined, lab?.hosts)
  if (lab) console.log('Experimental browser profiles enabled for', lab.hosts.size, 'hosts')
  const browser: Browser = await chromium.launch({
    // A machine without the bundled browser can name an installed one, such as "chrome".
    channel: process.env.BROWSER_CHANNEL || undefined,
    chromiumSandbox: process.env.BROWSER_SANDBOX !== 'off',
    args: [
      `--proxy-server=http://127.0.0.1:${gate.port}`,
      // Even requests to this machine go through the gate, which refuses them.
      '--proxy-bypass-list=<-loopback>',
      // Nothing may leave beside the gate.
      '--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--disable-background-networking',
      '--disable-dev-shm-usage',
    ],
  })
  // The container restarts the process, which is simpler than repairing a browser.
  browser.on('disconnected', () => process.exit(1))

  let line: Promise<unknown> = Promise.resolve()
  let waiting = 0
  /** One page at a time: a browser is heavy, and the gate counts what one page downloads. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (waiting >= maxWaiting)
      return Promise.reject(new Refusal('The browser is busy. Try again shortly.', 'unreachable'))
    waiting++
    const result = line.then(work).finally(() => waiting--)
    line = result.catch(() => {})
    return result
  }
  async function serve(query: Query, profile?: Profile) {
    gate.reset(profile?.address)
    const context = await browser.newContext({
      viewport: view,
      ...(profile ? contextProfile(profile, browser.version()) : {}),
      // A picture is shown small, so it is taken sharp.
      deviceScaleFactor: query.shot ? 2 : 1,
      serviceWorkers: 'block',
      acceptDownloads: false,
    })
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Refusal('The page took too long.', 'unreachable')),
        totalWait,
      )
    })
    try {
      const result = await Promise.race([open(context, query), late])
      return profile ? { ...result, labProfile: profile.name } : result
    } finally {
      clearTimeout(timer)
      // Closing the context also ends whatever the page was still doing.
      await context.close().catch(() => {})
    }
  }

  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'GET' || pathname !== '/open') return send(pathname === '/' ? 200 : 404, {})
    try {
      const text = searchParams.get('text') ?? ''
      const mark = text ? { before: searchParams.get('before') ?? '', text } : undefined
      const query = {
        url: publicUrl(searchParams.get('url') ?? ''),
        mark,
        shot: searchParams.has('shot'),
        expect: searchParams.get('expect')?.slice(0, 200) || undefined,
      }
      send(
        200,
        await inTurn(() =>
          lab ? lab.run(query, (profile) => serve(query, profile)) : serve(query),
        ),
      )
    } catch (error) {
      if (error instanceof Refusal) return send(422, { error: error.message, reason: error.reason })
      // The message of a browser error can name hosts. The site learns only that it failed.
      console.error(new Date().toISOString(), String(error).split('\n')[0])
      send(502, { error: 'Could not open the page.', reason: 'unreachable' })
    }
  })
  server.listen(port, host, () => console.log('Browser listening on', port))
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, () => void browser.close().finally(() => process.exit(0)))
}
void main()
