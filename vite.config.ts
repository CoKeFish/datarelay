import { defineConfig, type Connect } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { configuredAuthor } from './server/models'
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
    {
      // The passkey library is built for an earlier Stellar SDK and keeps its own copy.
      // Its two companion packages and the code of this page that hands it data must use
      // that same copy: objects of one copy are not accepted by another.
      name: 'datarelay-passkey-sdk',
      enforce: 'pre',
      async resolveId(source, importer) {
        if (!importer) return
        const fromCompanion = /[\\/]node_modules[\\/](passkey-kit-sdk|sac-sdk)[\\/]/.test(importer)
        const wanted =
          source === 'stellar-sdk-v16'
            ? '@stellar/stellar-sdk'
            : fromCompanion && source.startsWith('@stellar/stellar-sdk')
              ? source
              : undefined
        if (!wanted) return
        // Resolve as the passkey library itself would.
        const kit = resolve('node_modules/passkey-kit/dist/index.js')
        return this.resolve(wanted, kit, { skipSelf: true })
      },
    },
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
