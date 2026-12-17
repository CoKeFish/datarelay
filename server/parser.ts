import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

/** Identifies the extraction code that a published rule commits to. */
export const parserSha = createHash('sha256')
  .update(readFileSync('server/extract.ts', 'utf8').replaceAll('\r\n', '\n'))
  .digest('hex')
