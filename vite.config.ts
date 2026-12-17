import { defineConfig, type Connect } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { extract } from './server/extract'
import { keys, type Key } from './src/sources'

// Only fixed publisher URLs are fetched. A browser can supply a rule ID, never a destination.
const handle: Connect.NextHandleFunction = async (req, res, next) => {
  if (!req.url?.startsWith('/api/read/')) return next()
  const key = req.url.slice('/api/read/'.length) as Key
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' || !keys.includes(key)) {
    res.statusCode = 404
    res.end('{}')
    return
  }
  try {
    res.end(JSON.stringify(await extract(key)))
  } catch (err) {
    res.statusCode = 502
    res.end(
      JSON.stringify({
        error:
          err instanceof Error && err.message.includes('withheld')
            ? err.message
            : 'Could not reach the publisher. Try again or use a sample.',
      }),
    )
  }
}
// Identifies the extraction code that a published rule commits to. scripts/project.mjs agrees.
const parserSha = createHash('sha256')
  .update(readFileSync('server/extract.ts', 'utf8').replaceAll('\r\n', '\n'))
  .digest('hex')
export default defineConfig({
  define: {
    __PARSER_SHA__: JSON.stringify(parserSha),
    __CORE_WASM__: JSON.stringify(
      readFileSync('crates/target/wasm32-unknown-unknown/release/datarelay_browser.wasm').toString(
        'base64',
      ),
    ),
  },
  esbuild: { jsx: 'automatic' },
  plugins: [
    viteSingleFile(),
    {
      name: 'datarelay-sources',
      configureServer(s) {
        s.middlewares.use(handle)
      },
      configurePreviewServer(s) {
        s.middlewares.use(handle)
      },
    },
  ],
})
