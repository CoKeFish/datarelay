// Entry point of the hosted function. scripts/vercel.mjs bundles it.
import { createHandler } from './handler'
declare const __PARSER_SHA__: string

export default createHandler(__PARSER_SHA__, process.env.DATARELAY_SERVICE_SECRET)
