# Hosting DataRelay

The [README](../README.md#run-it-locally) covers running DataRelay on your own computer. This page covers putting it online.

## Publish the site

`npm run site:deploy` builds the page and its API and uploads them to the linked Vercel project. With private Vercel Blob storage connected to the project, the publishing service [creates its own Testnet key](../server/key.ts) on its first start and keeps it there. A server without that storage still works: the browser publishes by itself. Set `DATARELAY_API` to the address of a standalone server before building, and the host serves only the page and forwards `/api` to that server. The live demo runs this way, because a function cannot run a browser.

The [backup GitHub Actions schedule](../.github/workflows/update-oracles.yml) requests a check twice an hour and may run late. For five-minute feeds, use the standalone scheduler or another scheduler that calls `POST /api/tick` at least every five minutes.

## Host it on your own machine

`npm run server:build` writes the page, a single `server.cjs` file and the browser service to `build/`. Run `node build/server.cjs` with Node 22.19 or newer. It serves the site, creates its own publishing key on first start and checks for due oracles every five minutes without an external scheduler. `PORT` defaults to 8080. `DATA_DIR` holds the key, so keep it private and permanent. Set `DATARELAY_AUTHOR` to a command that reads a prompt on standard input, such as `codex exec --skip-git-repo-check --ephemeral -s read-only`, to enable **Ask AI**. Run that agent without tools and away from the key. A chat completions endpoint works too: set `DATARELAY_AI_URL` and `DATARELAY_AI_MODEL`, plus `DATARELAY_AI_KEY` if it asks for a token. Put a proxy with HTTPS in front, because browsers require it for signing. To add the browser, [deploy/compose.yml](../deploy/compose.yml) runs the site and [the browser](../deploy/browser.Dockerfile) in two containers; its first lines give the commands. `DATARELAY_BROWSER` tells the site where the browser is. Without it the site reads by download only.

For regional rendering tests, the [experimental browser lab](browser-lab.md) rotates local source addresses and Chromium profiles on a dedicated worker.
