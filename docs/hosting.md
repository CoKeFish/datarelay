# Hosting DataRelay

The [README](../README.md#run-it-locally) covers running DataRelay on your own computer. This page covers putting it online.

## Publish the site

`npm run site:deploy` builds the page and its API and uploads them to the linked Vercel project. With private Vercel Blob storage connected to the project, the publishing service [creates its own Testnet key](../server/key.ts) on its first start and keeps it there. A server without that storage still works: the browser publishes by itself. Set `DATARELAY_API` to the address of a standalone server before building, and the host serves only the page and forwards `/api` to that server. The live demo runs this way, because a function cannot run a browser.

The [backup GitHub Actions schedule](../.github/workflows/update-oracles.yml) requests a check twice an hour and may run late. For five-minute feeds, use the standalone scheduler or another scheduler that calls `POST /api/tick` at least every five minutes.

The response to `POST /api/tick` separates `published` from `unchanged` feed IDs. An unchanged check before the [confirmation deadline](reading.md#publication-schedule) sends no update. The worker remembers skipped checks in memory. A restart can cause another read, while the registry sequence and observation time still determine whether to publish. `POST /api/publish` also skips unchanged values before the deadline. A skipped response has `unchanged: true`, an empty transaction hash and the last published `observedAt` in milliseconds.

## Host it on your own machine

`npm run server:build` writes the page, a single `server.cjs` file and the browser service to `build/`. Run `node build/server.cjs` with Node 22.19 or newer. It serves the site, creates its own publishing key on first start and checks for due oracles every five minutes without an external scheduler. `PORT` defaults to 8080. `DATA_DIR` holds the key, so keep it private and permanent. Put a proxy with HTTPS in front, because browsers require it for signing. To add the browser, [deploy/compose.yml](../deploy/compose.yml) runs the site and [the browser](../deploy/browser.Dockerfile) in two containers; its first lines give the commands. `DATARELAY_BROWSER` tells the site where the browser is. Without it the site reads by download only.

For regional rendering tests, the [experimental browser lab](browser-lab.md) rotates local source addresses and Chromium profiles on a dedicated worker.

### The agent

The agent chooses what matters on a page, writes the name, the unit and the scale of each number, and picks a number from a description. Set up one or several. They are asked in this order, and each one only when those before it fail:

| Agent | Setting |
|---|---|
| A chat completions endpoint of your own, over HTTPS | `DATARELAY_AI_URL`, `DATARELAY_AI_MODEL` and, when needed, `DATARELAY_AI_KEY` |
| OpenAI, GPT-6 Sol | `OPENAI_API_KEY` |
| The Codex CLI with your own ChatGPT account, in [its own container](../server/agent.ts) | `COMPOSE_PROFILES=agent` and `DATARELAY_AGENT=http://agent:8091`. The header of [deploy/compose.yml](../deploy/compose.yml) has the command that signs in |
| Google, Gemini 3.5 Flash-Lite | `GEMINI_API_KEY` |
| Anthropic, Claude Haiku 5.5 | `ANTHROPIC_API_KEY` |
| DeepSeek, DeepSeek Flash | `DEEPSEEK_API_KEY` |
| A command that reads a prompt on standard input | `DATARELAY_AUTHOR` |

An agent that fails is left alone for two minutes. The hosted demo uses OpenAI first, with the next four behind it. Its keys live in a secret manager, Doppler, and only the server has them.

On December 20, 2026 we measured 40 saved pages with GPT-5.6 Sol and 14 of them again with GPT-6 Sol, which costs less and answered in 1.2 to 3.0 seconds. Finding what matters on a page takes about 2,200 tokens of text and 90 of answer: about 0.5 US cents at [the price of that day](https://developers.openai.com/api/docs/pricing). Describing a chosen number takes about 0.4 cents. Later readings cost nothing, because they do not use the agent.

The prompt holds text of pages that nobody reviewed. Run the agent without tools and away from the service key, as the container does: it has no shell, no web search, no key of the service and no way to the browser. Whatever it answers, only a line number, a scale from a fixed list, 10 characters of unit and 50 of name are kept. Each connection gets 60 questions an hour, and the server answers 600 a day. What was already answered is not asked again: for six hours about a page, and until the server restarts about a number.

### Directory labels

The standalone server keeps up to 2,000 table labels in `DATA_DIR/names.json`. Keep the directory on a persistent volume with one writer. A completed table reading updates its label before the reader returns. On a restart the directory loads the last complete file. If no label is available it uses the row and table name, with the column position in the details. The browser preview and stateless Vercel function have no persistent label store.

### What it records

Every problem is one line of JSON on the standard error of the process: when it happened, the request or the part of a round, the status, the reason and, when there is one, the whole hash of the transaction. A message that hides its cause from the visitor keeps it here. With Docker, `docker compose -f deploy/compose.yml logs app` shows them, and the file keeps the last 30 MB.

```json
{"at":"2026-12-20T14:40:38.004Z","step":"wallet/submit, sent again","why":"Another oracle was registered at the same moment. Try again. < trying to access contract data key outside of the footprint","tx":"82c1c589…"}
```

A line never says who asked: no connection address, no wallet and no description of what someone looked for. Of a page it keeps only the site. A source that stays broken is written once, and again when the reason changes. Requests for addresses that do not exist are left out.

### Deposits that pay for updates

For each confirmed publication the service divides the XLM charged by the number of readings in its batch. It averages up to 20 such costs from the past 24 hours and rounds up to 0.0001 XLM. The window lives in memory. Before the first valid sample after startup or after the last sample expires, the estimate uses `DATARELAY_FEE_XLM` (default 0.112). Set this to a positive XLM amount in the server environment. No margin is added.

The review screen shows what 30 days would cost at full publication frequency. The deposit quote uses the same estimate and the XLM price from Reflector. Each part rounds up to whole cents in test USDC. The network fee and exchange rate can change, and Trustless Work retains its fee, so the amount received may differ from actual costs. The browser sends the displayed `total` with `POST /api/deposit/open`. If the total changes, the service refuses to open the escrow and the payer reviews a fresh quote. Deploy the page and API together. Existing escrows retain their amounts.

Set `TRUSTLESS_WORK_KEY` to a key of [Trustless Work](https://docs.trustlesswork.com/trustless-work/introduction/developer-resources/request-api-key) for Testnet. The page then offers **Pay for its updates** on every oracle that this server keeps updated. The key stays on the server: the browser signs the payer's transactions and the server sends them. The server remembers each deposit in `deposits.json`, inside `DATA_DIR`, next to its key. With [deploy/compose.yml](../deploy/compose.yml), put the variable in a `.env` file beside it that only the operator can read. `TRUSTLESS_WORK_API` changes the address of the API, which defaults to the one for Testnet.

### APIs that ask for a key

Set `DATARELAY_KEYS` to a JSON list. Each entry names a host, a path and where the API expects the key.

```json
[
  { "host": "api.example.com", "path": "/v1/prices", "header": "Authorization", "value": "Bearer <key>" },
  { "host": "data.example.org", "path": "/", "query": "apikey", "value": "<key>" }
]
```

- The key goes only to that host, to addresses under that path, and only with a download. It does not follow a redirect to another host, and it never goes through the browser that opens pages.
- Give the narrowest path that covers the data. Any visitor can read an address under it through your server, with your key and your quota.
- The rule of an oracle holds the address and never the key. When an API repeats the request in its answer, the key is replaced by `[key]` before anything is kept or shown.
- A mistake in the list stops the server when it starts. The message names the entry and the field, never the value.
- With [deploy/compose.yml](../deploy/compose.yml), put the variable in a `.env` file next to it and keep that file out of any repository.
