// Entry point of the hosted function. scripts/vercel.mjs bundles it.
import { createHandler } from './handler'
import { serviceKey } from './key'
declare const __PARSER_SHA__: string

// The host sets one of these when private storage is connected to the project.
const { BLOB_STORE_ID, BLOB_READ_WRITE_TOKEN } = process.env
const hasStorage = Boolean(BLOB_STORE_ID || BLOB_READ_WRITE_TOKEN)
export default createHandler(__PARSER_SHA__, hasStorage ? serviceKey : undefined)
