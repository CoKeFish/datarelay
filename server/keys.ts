// Keys for the APIs that ask for one. They stay on the server. A rule is public, so it
// never carries a key: the same rule reads nothing on a server that lacks the key.

/** One key. It is sent only to its own host, and only to addresses under its path. */
export type ApiKey = {
  host: string
  path: string
  /** Where the API expects the key: a request header, or a parameter of the address. */
  header?: string
  query?: string
  value: string
}

const hostName = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const headerName = /^[A-Za-z][A-Za-z0-9-]{0,63}$/
const queryName = /^[\w.-]{1,64}$/
/** Headers that belong to the connection or to a session, not to an API key. */
const reserved = new Set(['host', 'content-length', 'transfer-encoding', 'connection', 'cookie'])
/** Shorter than this, a key could not be told apart from ordinary text in an answer. */
const shortest = 8

/** The part that is secret: "Bearer abc123" is a word for the API and then the key. */
const secretOf = (value: string) => value.split(' ').at(-1)!

/**
 * The keys an operator configured, as a JSON list. A mistake names the entry and the
 * field, never the value, so an error can be logged without leaking a key.
 */
export function parseKeys(text = ''): ApiKey[] {
  if (!text.trim()) return []
  let list: unknown
  try {
    list = JSON.parse(text)
  } catch {
    throw Error('DATARELAY_KEYS is not valid JSON.')
  }
  if (!Array.isArray(list)) throw Error('DATARELAY_KEYS must be a list.')
  return list.map((entry: unknown, i) => {
    const fail = (what: string) => Error(`DATARELAY_KEYS, entry ${i + 1}: ${what}`)
    if (!entry || typeof entry !== 'object') throw fail('it must be an object.')
    const { host, path, header, query, value } = entry as Record<string, unknown>
    if (typeof host !== 'string' || !hostName.test(host))
      throw fail('"host" must be a host name in lower case, such as api.example.com.')
    if (typeof path !== 'string' || !path.startsWith('/'))
      throw fail('"path" must start with "/". The key goes only to addresses under it.')
    if ((header === undefined) === (query === undefined))
      throw fail('give "header" or "query", one of the two.')
    if (
      header !== undefined &&
      (typeof header !== 'string' || !headerName.test(header) || reserved.has(header.toLowerCase()))
    )
      throw fail('"header" is not a header that can carry a key.')
    if (query !== undefined && (typeof query !== 'string' || !queryName.test(query)))
      throw fail('"query" is not the name of a parameter.')
    if (
      typeof value !== 'string' ||
      value.length > 4096 ||
      /[\r\n]/.test(value) ||
      secretOf(value).length < shortest
    )
      throw fail(`"value" must be one line, with a key of ${shortest} characters or more.`)
    return header === undefined
      ? { host, path, query: query as string, value }
      : { host, path, header: header as string, value }
  })
}

const under = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(path.endsWith('/') ? path : path + '/')

/** The key of an address, if its host and its path have one. The longest path wins. */
export function keyFor(keys: ApiKey[], address: string) {
  if (!keys.length) return
  const { hostname, pathname } = new URL(address)
  const host = hostname.replace(/\.$/, '')
  return keys
    .filter((key) => key.host === host && under(pathname, key.path))
    .sort((a, b) => b.path.length - a.path.length)[0]
}

/**
 * What to send for one address: the address and the headers, with its key when it has
 * one. It is worked out again for every redirect, so a key never follows a redirect to
 * another host or to a path it was not given for.
 */
export function withKey(keys: ApiKey[], address: string) {
  const key = keyFor(keys, address)
  const headers: Record<string, string> = {}
  if (!key) return { url: address, headers }
  if (key.header) return { url: address, headers: { [key.header]: key.value } }
  const url = new URL(address)
  url.searchParams.set(key.query!, key.value)
  return { url: url.href, headers }
}

/** An API can repeat the request in its answer. No key leaves this server inside a page. */
export function redact(text: string, keys: ApiKey[]) {
  let clean = text
  for (const { value } of keys)
    for (const secret of new Set([value, secretOf(value), encodeURIComponent(secretOf(value))]))
      clean = clean.split(secret).join('[key]')
  return clean
}
