import { defineConfig, type Connect } from 'vite'
import { readFileSync } from 'node:fs'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { configuredAuthor } from './server/author'
import { createHandler } from './server/handler'
import { parseKeys } from './server/keys'
import { browseWith } from './server/render'
import { parserSha } from './server/parser'

const api = createHandler(
  parserSha,
  undefined,
  configuredAuthor(),
  browseWith(process.env.DATARELAY_BROWSER),
  parseKeys(process.env.DATARELAY_KEYS),
)
const handle: Connect.NextHandleFunction = (req, res, next) => {
  if (req.url?.startsWith('/api/')) void api(req, res)
  else next()
}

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
