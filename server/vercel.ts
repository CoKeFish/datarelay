// Entry point of the hosted function. scripts/vercel.mjs bundles it.
import { get, put } from '@vercel/blob'
import { configuredAuthor } from './author'
import { createHandler } from './handler'
import { parseKeys } from './keys'
import { serviceKey, type KeyStore } from './key'
declare const __PARSER_SHA__: string

const path = 'service-key-v1'
const blobStore: KeyStore = {
  async read() {
    const found = await get(path, { access: 'private', useCache: false })
    return found?.stream ? new Response(found.stream).text() : null
  },
  create: (secret) =>
    put(path, secret, { access: 'private', allowOverwrite: false, contentType: 'text/plain' }),
}
// The host sets one of these when private storage is connected to the project.
const { BLOB_STORE_ID, BLOB_READ_WRITE_TOKEN } = process.env
const hasStorage = Boolean(BLOB_STORE_ID || BLOB_READ_WRITE_TOKEN)
export default createHandler(
  __PARSER_SHA__,
  hasStorage ? () => serviceKey(blobStore) : undefined,
  configuredAuthor(),
  undefined,
  parseKeys(process.env.DATARELAY_KEYS),
)
