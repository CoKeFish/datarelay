// What went wrong, one line of JSON each, where the process writes its errors. Docker and
// Vercel keep that output. A line says what was being done, why it failed and which
// transaction it was. It never says who asked: no connection address, no wallet, no
// description of what someone looked for, and of a page only its site.

/** Pages carry what a visitor typed, and an address can carry a key. Keep the site alone. */
const sitesOnly = (text: string) => text.replace(/\bhttps?:\/\/([^\s/?#"']+)[^\s"']*/g, '$1')
const short = (text: string, most: number) =>
  text.length > most ? text.slice(0, most) + '…' : text

/** An error and the errors behind it. The message a visitor gets can leave out the cause. */
function chain(error: unknown) {
  const all: unknown[] = []
  let at = error
  while (at !== undefined && at !== null && all.length < 5) {
    all.push(at)
    at = at instanceof Error ? at.cause : undefined
  }
  return all
}
export function siteOf(address: string) {
  return URL.canParse(address) ? new URL(address).host : undefined
}

export type About = { status?: number; reason?: string; oracle?: string; site?: string }
/** Write down a problem. `step` names the request or the part of a round that failed. */
export function note(step: string, error: unknown, about: About = {}) {
  const errors = chain(error)
  const said = errors.map((e) => (e instanceof Error ? e.message : String(e)))
  const tx = errors.map((e) => (e as { hash?: unknown })?.hash).find((h) => typeof h === 'string')
  const why = short(sitesOnly([...new Set(said)].join(' < ')), 400)
  console.error(
    JSON.stringify({ at: new Date().toISOString(), step: short(step, 60), ...about, why, tx }),
  )
}
