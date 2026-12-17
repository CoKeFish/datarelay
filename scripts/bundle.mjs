import { build } from 'esbuild'
import { parserSha } from '../server/parser.ts'

/** One CommonJS file with every dependency, so the host installs nothing. */
export const bundle = (entry, outfile, options = {}) =>
  build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    define: { __PARSER_SHA__: JSON.stringify(parserSha) },
    ...options,
  })
