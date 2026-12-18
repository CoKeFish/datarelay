// Asks the browser of server/browser.ts to open a page. The site itself never runs one,
// so no page ever shares a process with the publishing key.
import { publicUrl, Refusal, type PageData, type RefusalReason, type Spot } from '../src/recipe'

export type Opened = {
  html: string
  data: PageData[]
  marked: boolean
  shot?: string
  labProfile?: string
}
/**
 * Open a public page. `mark` frames a number, `shot` also takes a picture, and `expect`
 * is text the page must show before it is read, for data that arrives late.
 */
export type Browse = (
  url: string,
  options?: { mark?: Spot; shot?: boolean; expect?: string },
) => Promise<Opened>

/** A page waits in line and then has 40 seconds. */
const wait = 90_000

/** `base` is the address of the browser, such as http://browser:8090. Without it there is none. */
export function browseWith(base = ''): Browse | undefined {
  const root = base.trim().replace(/\/$/, '')
  if (!root) return
  return async (input, { mark, shot, expect } = {}) => {
    const query = new URLSearchParams({ url: publicUrl(input) })
    if (mark) {
      query.set('before', mark.before)
      query.set('text', mark.text)
    }
    if (shot) query.set('shot', '1')
    if (expect) query.set('expect', expect)
    const response = await fetch(`${root}/open?${query}`, { signal: AbortSignal.timeout(wait) })
    const answer = (await response.json()) as Opened & { error?: string; reason?: RefusalReason }
    if (!response.ok)
      throw new Refusal(answer.error ?? 'Could not open the page.', answer.reason ?? 'unreachable')
    return answer
  }
}
