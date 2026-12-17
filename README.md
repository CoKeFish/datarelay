# DataRelay

**Turn numbers from public web pages and JSON APIs into oracles for Stellar smart contracts, without writing code.**

[Open DataRelay](https://datarelay-stellar.vercel.app) · [Try the simulator](https://datarelay-stellar.vercel.app/#playground) · [Verify the Testnet payment](#proof-on-testnet) · [Run locally](#run-it-locally)

[![DataRelay home screen with Create oracle, Try demo and sample feeds](docs/datarelay.png)](https://datarelay-stellar.vercel.app)

Pick a number, inspect the source excerpt and set how often to check it. Publish one field or [combine up to eight](#a-composite-oracle) under a single ID. A Soroban contract can then read the values and decide when to act.

**In the recorded freight demo**, the contract applied a 62.30% surcharge to a 1,000 XLM order, transferred [623 test XLM](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) and [rejected a second charge](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b). The same registry code also powers a weather oracle. Open **Testnet proof → Templates** to inspect both deployments or [deploy your own](contracts/DEPLOY.md).

**Stellar Testnet** · [Oracle Registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) · [Freight Consumer](https://stellar.expert/explorer/testnet/contract/CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4)

Built for the [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon) hackathon on Stellar.

## The problem

The [Old Dominion fuel surcharge page](https://www.odfl.com/us/en/resources/fuel-surcharge.html) lists rates for multiple kinds of shipments. A consumer that picks the first percentage can apply an LTL rate to a container order or use a rate for the wrong week. The demo checks the shipment category and service date separately from the age of the reading.

## How it works

1. Paste any public HTTPS page or JSON address. DataRelay opens it from its server and lists the numbers it finds in tables, text and JSON. Select the ones you need, from one address or from several. A page that draws its numbers with scripts is opened in a browser on the server, which also lists the data addresses that the page loads. [Five presets](src/sources.ts) also carry the dates a freight rate applies to.
2. Preview the value, units and evidence. A web reading includes a SHA-256 hash of the extracted evidence.
3. Approve the reading and refresh interval. The dashboard checks active feeds while the page is open. A failed check retains the last accepted reading and blocks consumption until a successful retry.
4. Select **Publish to Testnet**. The browser registers the rule. Its source is the recipe: the address, the position of the number, its decimal mark and its scale, so anyone can repeat the reading. A **composite oracle** lets a contract fetch several readings by one group ID. The DataRelay service then reads the pages itself and keeps publishing after the page closes.
5. In Playground, the Rust rule that the contract uses calculates the surcharge. The simulation rejects a category mismatch, a date outside the rate period, an unavailable oracle, an old or future reading, an invalid amount or a previously paid order ID. **Pay on Testnet** sends the same order to the deployed freight contract.

## Try it in 2 minutes

DataRelay starts in your browser’s preferred supported language and falls back to English. Choose **EN / ES / PT** on the home page or in the workspace. Your choice stays in this browser. Dates and numbers follow your language. Source excerpts, custom names and contract IDs stay as entered.

| English | Español | Português (Brasil) |
|---|---|---|
| Try demo | Probar demo | Ver demo |
| Create oracle | Crear oráculo | Criar oráculo |
| Simulate payment | Simular pago | Simular pagamento |
| Testnet proof | Prueba en Testnet | Prova na Testnet |

**Fastest route.** Open [Playground](https://datarelay-stellar.vercel.app/#playground), select **Simulate payment**, then **Test duplicate payment**. This runs the contract’s Rust rules locally in WebAssembly. No funds move. **Try demo** starts with the next unused order ID, so you can repeat the walkthrough without clearing your history.

**Build the freight oracle yourself**

1. Open the [live demo](https://datarelay-stellar.vercel.app), or [start the app locally](#run-it-locally), and select **Launch app → Freight rates**. Keep **Container · ODFL 705** selected.
2. Enable **Use a built-in sample** for a repeatable demo. Leave it unchecked to fetch the publisher's page instead.
3. Select **Preview reading**, **Approve & create**, then **Test in Playground**.
4. Try **Wrong category** and **Expired rate**. Press **Simulate payment** for each to log the rejection in **Activity**.
5. Choose **Valid order**. With the sample rate of 62.30% and a 1,000 USDC base, the surcharge is 623.00 simulated USDC. Enter decimals with a point or comma, without thousands separators. Simulate it and select **Test duplicate payment**. A second payment is blocked.

The simulator uses **USDC** as its example unit. **Testnet proof** shows a separate recorded run in **test XLM**. There is no currency conversion.

### Publish and pay on Testnet

1. Select **Launch app → Freight rates** again and leave the sample option off. Preview, approve and create the oracle.
2. Select **Publish to Testnet**. The first time, Friendbot funds a test account and the oracle is registered and published in two transactions. It took between 16 and 25 seconds in our checks on December 17, 2026.
3. Select **Test in Playground**, choose **Wrong category** and then **Pay on Testnet with test XLM**. The contract refuses it.
4. Choose **Valid order** and pay. The result links to the transaction. Paying again shows the duplicate rejection of the contract.

The test account's secret key is stored in this browser's local storage. It controls only worthless Testnet funds. Never send real funds to it.

**Docs → Reset sandbox** restores the five sample oracles and clears local history and payment records.

### Try any address

Select **Launch app**, paste an address and select **Create oracle → Find numbers**. For example, the [reference rates of the European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) gave 57 numbers on December 17, 2026. Select up to eight, review each value with its evidence, set a name and a unit, and create the oracles. **Exchange rates** runs the same steps on a [JSON API](https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP).

- The address must be public HTTPS, with no login, port or credentials. The server never connects to a private network and reads at most 2 MB.
- A number is found again by where it is, never by its value: a table cell by caption, row label and column, a number in text by the words around it, and a JSON field by its path. Listing and reading share [one code path](server/page.ts).
- A page that draws its numbers with scripts gives none to a download. On a server with a browser, DataRelay then opens it in headless Chromium and lists what the scripts drew. The recipe records it as `via=browser`, so every refresh opens the page the same way. Numbers need at most six decimal places.
- **Data this page loads** lists the JSON addresses that the page requested while it opened. A table that shows a few rows at a time gets all of them from one of these addresses, so reading the address gives every row and needs no browser afterwards.
- In a JSON list, a row is found by one of its own values, such as `[code=XLM]`, and not by its position. The list can change order or length and the recipe still reads the same row. If that name disappears or repeats, the reading is withheld.
- **Show where it is on the page** returns a picture of the page as the server's browser shows it, with the number framed.
- The browser says it is headless Chromium and does not try to pass as a person. A site that refuses automated readers stays unread.
- Each page writes numbers its own way. The recipe keeps the decimal mark of the page, taken from its declared language, so `89.900` on a page in Spanish is 89,900. **Scale** turns cents into units.
- **Largest change accepted** is 25% of the first value unless the owner chooses otherwise. A price in a sale needs **Any change**.
- **Refresh every** sets the target interval from 5 minutes to 24 hours. The service checks which readings are due when it wakes. A reading stays valid for three intervals. See [scheduling](#publish-the-site) for hosting limits.
- **See it highlighted on the page** opens the page itself and marks the number that was read, in browsers that support text fragments.
- A reading that fails says why: **Page changed**, **Site blocked** or **No answer**. When the page changed, **Find the number again** starts a new recipe for the same address.
- On a server with an agent, **Ask the agent** writes the recipe for the number that a sentence describes: which number, its scale, its unit and its name. The owner still reviews it. In our check, the Codex CLI answered "current price of Cyberpunk 2077 in Colombian pesos" on a Steam address in 7 seconds with the final price, a scale of 100 and the unit COP.

### A page drawn by scripts

On December 17, 2026, a download of the [asset list of StellarExpert](https://stellar.expert/explorer/public/asset) gave no numbers. The browser gave 61, and four data addresses. From one of them we published the composite oracle "Stellar assets" with the prices of XLM, USDC and AQUA, each found as `$._embedded.records[code=…].price` ([transaction](https://stellar.expert/explorer/testnet/tx/0d93c06069e5ae593de5ca8d150d7f19d1e8f3c5559bbc157248ecf1a0478fa9)). From the page as drawn we published "XLM payments", which the service reads again through the browser every 5 minutes.

### A composite oracle

Add numbers from several addresses with **Add numbers from another address**, then select **Keep them in one composite oracle** and name it. One transaction registers its members and the group. On December 17, 2026 we created "Game prices" this way from three Steam addresses and read it back from the contract: `get_group_latest` returned 59,700, 131,235 and 59,999 COP in one call. A member that stops updating leaves a gap, and the others stay readable.

## Proof on testnet

The [recorded run](contracts/deployments/settlement.json) used fresh Friendbot-funded accounts on December 17, 2026. The publisher and payer were distinct from the registry owner. The owner received the demonstration payment. All balances in the JSON file are in stroops (10,000,000 per XLM).

| Claim | Evidence |
|---|---|
| Deploy Oracle Registry | [CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY](https://stellar.expert/explorer/testnet/tx/346d1eb1efd536d71b9c5c5001b3f06ac4b433504fc6122a5c68bbc6ccb173d1) |
| Deploy Freight Consumer with the registry and native XLM token | [CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4](https://stellar.expert/explorer/testnet/tx/06e3962c47fd0ffd32ff35779a699892c8573e48f14189758a4b1e81b3d9a34d) |
| Install three named rules in one transaction | [Installation](https://stellar.expert/explorer/testnet/tx/e86ad5eaf8245d4f8b4a408b9c2aa672125033ab60913a44b5f8bb4762719ebb) |
| Deploy the same registry for temperature alone | [CD3IDUKD6QTFHYQNZELXJLLVM3DJTASMICC3CKS6CMFUDSL4AGGQA4F4](https://stellar.expert/explorer/testnet/contract/CD3IDUKD6QTFHYQNZELXJLLVM3DJTASMICC3CKS6CMFUDSL4AGGQA4F4) · [Publication](https://stellar.expert/explorer/testnet/tx/03d84160d51caddd0aea4f3a92b7467fed91aa7707d295742c6c5bba45d25295) |
| Publish container 62.30%, LTL 40.82% and US diesel 5.015 USD/gal | [Batch in ledger 6303766](https://stellar.expert/explorer/testnet/tx/5b8dd61085db41d813d7b2a861db56e35fa14a643c5d273ea99cf970dbbd7900) |
| Transfer the 623 XLM surcharge on a 1,000 XLM base | [Settlement in ledger 6303775](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) |
| Reject the same order under a new transaction sequence, error 101 | [Failed retry in ledger 6303776](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b) |

Wrong category (105) and out-of-period (110) were rejected during RPC simulation. The duplicate was also submitted to the ledger. The recipient balance stayed at 17,349.7008485 test XLM after the retry. Failed transactions can still cost the payer network fees.

## Why Stellar

Soroban lets multiple consumers read one versioned observation and enforce their own acceptance rules. The freight contract looks up the rate of the service day, rechecks it, transfers the surcharge and stores a receipt in one transaction. A failed transfer rolls back the receipt.

### Stellar tools used

| Tool | What it does here | Where in the code |
|---|---|---|
| Soroban SDK | Registry, consumer, typed cross-contract calls and tests | [Rust workspace](contracts/) |
| JS SDK contract client and Friendbot | Register, publish and settle from the browser | [Testnet module](src/testnet.ts) |
| OpenZeppelin stellar-access and stellar-contract-utils | Administrator authorization and emergency pause | [Registry](contracts/registry/src/lib.rs) |
| Stellar Asset Contract | Transfers test XLM with payer authorization | [Freight Consumer](contracts/freight/src/lib.rs) |
| Stellar CLI and JS SDK | Build, deploy, publish and inspect transactions | [Demo](scripts/testnet.mjs) · [Verifier](scripts/verify-testnet.mjs) |

## How it differs

<!-- Name the closest existing projects or services and say what each one does well. -->

| Alternative | What it solves | What is missing for this case |
|---|---|---|
| [Reflector](https://github.com/reflector-network/reflector-contract) | Asset price oracles | The freight case also binds a web extraction rule, shipment type, service period and excerpt hash to an order. |

## Architecture

```mermaid
flowchart LR
    A[Public web source] --> B[Node extraction rules]
    B --> C[React workspace]
    G[Any public page or JSON] --> PR[Guarded reader, numbers by position]
    PR --> C
    PR --> S
    G -->|Pages drawn by scripts| BR[Headless Chromium, alone in a container behind a gate]
    BR --> PR
    AG[Optional agent] -.->|Chooses a number| C
    C <--> D[Shared Rust rules via WebAssembly]
    C -->|Test account registers and pays| R[Oracle Registry]
    GH[GitHub Actions backup, every 30 minutes] -->|Wakes| S[Publishing service]
    Watch[Standalone scheduler, every 5 minutes] -->|Wakes| S
    B --> S
    S -->|Publishes with its own key| R
    M[JSON template] --> CLI[Stellar CLI and JS SDK]
    B --> CLI
    CLI -->|Installs a project and publishes| R
    R -->|Versioned reading| H[Freight Consumer]
    H -->|Authorized surcharge| T[Stellar Asset Contract]
```

| Folder | Responsibility |
|---|---|
| [crates/core](crates/core/src/lib.rs) | The only copy of the publication limits and the payment rule. Pure Rust. |
| [contracts](contracts/) | Storage, signatures, time and token transfers around that rule. |
| [crates/browser](crates/browser/src/lib.rs) | WebAssembly exports of the same rule for the simulator. |
| [src/rule.ts](src/rule.ts) | Turns a reading and its source into the integers, limits and hash stored on-chain. The browser and the scripts share it. |
| [src/testnet.ts](src/testnet.ts) | Everything the browser sends to Stellar. |
| [src/useWorkspace.ts](src/useWorkspace.ts) and [src/components](src/components/) | State and screens. |
| [src/i18n.ts](src/i18n.ts), [messages](src/messages.json) and [formatters](src/format.ts) | Language selection, translations, dates, amounts and activity labels. |
| [server/extract.ts](server/extract.ts) | Reviewed parsers for the fixed publishers. |
| [src/recipe.ts](src/recipe.ts) | The position of a number in a page, and how it is stored in the rule source. |
| [server/page.ts](server/page.ts) and [server/public-fetch.ts](server/public-fetch.ts) | Find the numbers of any page, and download it without reaching private networks. |
| [server/browser.ts](server/browser.ts) and [server/gate.ts](server/gate.ts) | The browser for pages drawn by scripts, and the only way out it has: HTTPS to public addresses. |
| [server/read.ts](server/read.ts) and [server/render.ts](server/render.ts) | Read an origin by download or by asking the browser, which runs apart from the site. |
| [server/author.ts](server/author.ts) | Optional agent that chooses a number from a description. |
| [server/service.ts](server/service.ts) and [server/handler.ts](server/handler.ts) | The publishing service, its guard and its HTTP API. |
| [scripts](scripts/) | Install, publish, verify and test a project from a template. |
| [deploy](deploy/) | The two containers of a machine of your own: the site and the browser. |

## Design decisions

<!-- Newest first. If a decision is reversed, add a new row that says so instead of deleting the old one. -->

| Date | Decision | Why | What we discarded |
|---|---|---|---|
| 2026-12-17 | Open pages drawn by scripts in headless Chromium, with [Playwright](server/browser.ts), in a container apart from the site. | Those pages give nothing to a download. The browser loads content that nobody reviewed, so it holds no key and no volume, keeps Chromium's sandbox, and leaves only through [a gate](server/gate.ts) that connects to public HTTPS addresses it resolved itself. | Self-hosted Firecrawl: its open version has no page actions and brings several more services. A browser inside the process that signs. Turning the sandbox off. |
| 2026-12-17 | List the data addresses a page loads, and find the rows of a JSON list by name. | A virtualized table draws only the rows on screen, so even a browser sees a few. The address behind it has all of them. A name survives a list that changes order. | Scrolling the table and reading what appears. Rows by position only. |
| 2026-12-17 | The hosted page forwards its API to one standalone server. | A function host cannot run a browser, and one service with one key is simpler to reason about than two. | Two services publishing side by side. |
| 2026-12-17 | Localize the interface in English, Spanish and Brazilian Portuguese. | Builders can change language without losing an order or altering source evidence. | Translating source data or requiring a page reload. |
| 2026-12-17 | Give each demo a fresh order ID and keep the previous receipts. | A returning visitor can run the demo again and deliberately test duplicate protection. | Resetting payment history or reusing a paid order by default. |
| 2026-12-17 | Derive the refresh interval from how long a reading stays valid: one check in each third of it. | The owner's choice is already on-chain as the maximum age, so the service needs no database to honor it. | One fixed schedule for every oracle. A new field in the rule. |
| 2026-12-17 | Add [composite oracles](contracts/registry/src/lib.rs): a group of feeds created in one transaction and read with one number. | A price list or a basket is one thing for its consumer. Members keep their own rule, limits and history, and a silent one leaves a gap instead of a stale value. | One reading holding a list of values, which would share one limit and one freshness. |
| 2026-12-17 | Make the recipe say how to read the number: its decimal mark and its scale. | `89.900` and cents are properties of each page. Whoever writes the recipe, a person or an agent, decides them once, and the reader only follows. | Guessing the format again at every reading. Fixing a 25% limit for every field. |
| 2026-12-17 | Read any public page from the server and store the position of the number in the [rule source](src/recipe.ts). | The product is for arbitrary pages. A rule that says what it reads can be repeated by anyone and kept updated by the service. This reverses the browser-only reading of JSON APIs below. | Five hand-written parsers only. Keeping recipes in a private database. |
| 2026-12-17 | Let an [agent](server/author.ts) write the recipe, never code or values. | A page can try to instruct an agent. Only a line number, a scale, a unit and a name are kept from its answer, and the owner reviews them. | Running scraper code written by a model next to the signing key. |
| 2026-12-17 | Sort every failed reading into changed, blocked or unreachable. | The owner needs to know whether to approve a new rule, change the source or wait. Nothing is published in any of the three cases. | One generic error. |
| 2026-12-17 | Find the rate by the service day, in an [index of the last 12 periods](contracts/registry/src/lib.rs). | The LTL page announces the following week. With only the latest reading, a rate could not be used during its own week. | Asking the payer to settle before the service. Keeping one feed per week. |
| 2026-12-17 | Let the service create its own key and let anyone wake it. | No person or build handles the key. A caller chooses a feed number, never a value or a URL, so the schedule needs no secret. | Storing a signing key in the CI provider or in an environment variable. |
| 2026-12-17 | Renew contract data on every write, for 30 days. | Stellar archives what nobody renews. The first version would have expired during the judging period. | A separate renewal job. |
| 2026-12-17 | Keep one [payment rule](crates/core/src/lib.rs) for the contract and the simulator, with the same error codes. | The two former copies disagreed on the maximum age of a reading. | Testing two implementations against each other. |
| 2026-12-17 | Publish from the browser with a disposable Testnet account. | Anyone can create an oracle and see a contract use it without installing a wallet. | Keeping a publisher key on the server. Requiring a wallet extension for a Testnet demo. |
| 2026-12-17 | Carry the courier’s envelope into the mark, illustrated guide and receipt. | The three steps stay visible together and the proof is one click away. | Dark globe walkthrough with a separate panel for every step. |
| 2026-12-17 | Give the courier a letter and put the Testnet receipt behind a postmark. | Tie the identity to the journey of a reading. Keep simulations clearly labeled. | A decorative globe as the main identity. |
| 2026-12-17 | Render the globe locally with a 3D projection on Canvas. | Keeps the demo self-contained and usable offline. | Remote tiles or a required WebGL context. |
| 2026-12-17 | Reuse compiled WASM, deterministic per-project addresses and owner-scoped feed names. | A retry recovers the same contracts and history without storing private keys in the application. | Redeploying for every reading or adding a factory contract. |
| 2026-12-17 | Share one registry across feeds and keep the consumer independent. | A payer pins a specific version, sequence, rule hash and spending cap. | One deployment per feed and a price-only schema. |
| 2026-12-17 | Pin Soroban SDK 28.0.0 for the two contracts. | The published OpenZeppelin 0.8.0 crates depend on SDK 28. Both binaries ran on protocol 30. | Mixing SDK 30 host types with SDK 28 dependencies. |
| 2026-12-17 | Inspect public JSON APIs directly in the browser. | A single response can feed independently monitored fields while the server stays restricted to known publishers. | A server proxy for arbitrary URLs. |
| 2026-12-16 | Run Rust checks as [WebAssembly in the browser](crates/browser/src/lib.rs). | The offline demo exercises the arithmetic and rejection paths. | A separate mock payment formula. |
| 2026-12-16 | Limit [extraction](server/extract.ts) to fixed publisher URLs and field rules. | Review each parser and avoid sending arbitrary URLs to the server. | Running generated scraper code. |

## Run it locally

Tested with Node.js 22.22.0, npm 10.9.4, Rust 1.95.0 and rustup. Run these commands from the project root.

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

Open the local URL printed by Vite. No environment variables are required. After editing Rust, restart the dev command to rebuild the embedded module.

Run the linter and tests, type-check, build and serve the single-file app with web readings enabled.

```bash
npm run lint
npm test
npm run build
npm run preview
```

For offline use, open `dist/index.html` directly in a modern browser. Only built-in samples are available in this mode.

### Build and verify the contracts

Use Stellar CLI 28.0.0 for the WASM build. The browser module and the Soroban contracts use separate targets.

```bash
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
npm run testnet:verify
```

### Publish the site

`npm run site:deploy` builds the page and its API and uploads them to the linked Vercel project. With private Vercel Blob storage connected to the project, the publishing service [creates its own Testnet key](server/key.ts) on its first start and keeps it there. A server without that storage still works: the browser publishes by itself. Set `DATARELAY_API` to the address of a standalone server before building, and the host serves only the page and forwards `/api` to that server. The live demo runs this way, because a function cannot run a browser.

The [backup GitHub Actions schedule](.github/workflows/update-oracles.yml) requests a check twice an hour and may run late. For five-minute feeds, use the standalone scheduler or another scheduler that calls `POST /api/tick` at least every five minutes.

### Host it on your own machine

`npm run server:build` writes the page, a single `server.cjs` file and the browser service to `build/`. Run `node build/server.cjs` with Node 22.19 or newer. It serves the site, creates its own publishing key on first start and checks for due oracles every five minutes without an external scheduler. `PORT` defaults to 8080. `DATA_DIR` holds the key, so keep it private and permanent. Set `DATARELAY_AUTHOR` to a command that reads a prompt on standard input, such as `codex exec --skip-git-repo-check --ephemeral -s read-only`, to enable **Ask the agent**. Run that agent without tools and away from the key. Put a proxy with HTTPS in front, because browsers require it for signing. To add the browser, [deploy/compose.yml](deploy/compose.yml) runs the site and [the browser](deploy/browser.Dockerfile) in two containers; its first lines give the commands. `DATARELAY_BROWSER` tells the site where the browser is. Without it the site reads by download only.

### Deploy from a template

The [deployment guide](contracts/DEPLOY.md) covers the [freight](contracts/templates/bridge.json) and [weather](contracts/templates/weather.json) templates. The first four commands below validate the default project, prepare two dedicated Testnet identities in the OS credential store, install the contracts and verify their state. Publishing again advances the observations. No settlement occurs during deployment.

```bash
npm run oracle:plan
npm run oracle:setup
npm run oracle:deploy
npm run oracle:verify
npm run oracle:publish
```

To create a separate market data project, run `npm run oracle:init -- markets xlm eur`, review the new JSON, then use `npm run oracle:deploy -- contracts/templates/markets.json`. CLI deployment supports the seven reviewed fields. Oracles of any other address are created in the browser.

`npm run oracle:smoke` tests the installed default freight project with a fresh Friendbot-funded payer. It sends a test XLM payment and an intentionally rejected duplicate. It requires a fresh published rate. Verify its receipt with `npm run testnet:verify -- .stellar/deployments/settlement.json`.

The read-only verifier compares the recorded deployment hashes, registry calls, evidence, payment and failed retry with Stellar RPC. RPC transaction retention and Testnet resets limit how long independent verification is possible.

For a separate disposable demo, run `npm run testnet:demo`. This command publishes current web extracts and test transactions publicly, including one deliberately failed duplicate. It uses only Testnet, requests Friendbot funding and keeps signing keys in memory for the duration of the process. It writes a new report to `dist/testnet-proof.json`. Run `npm run testnet:verify -- dist/testnet-proof.json` before the next web build clears that directory. The dashboard displays the recorded template deployments and settlement. The [original demo receipt](contracts/testnet-proof.json) remains available separately. See the [contract guide](contracts/README.md) for authorization, storage and timing rules.

## Measured results

<!-- Our own measurements only: fees, time, limits. Say how and when each one was taken. -->

| What | Result | How it was measured |
|---|---|---|
| Cost of creating the registry | 29.78 test XLM, mostly 30 days of storage for its code | Simulation on Testnet on December 17, 2026 |
| Rust tests | 17 contract tests and 3 rule tests passed | `npm run contracts:test` on December 17, 2026 |
| TypeScript tests | 65 passed, including locale handling and repeat payments | `npm test` on December 17, 2026 |
| Optimized WASM | 22,185 bytes registry and 11,022 bytes consumer | Stellar CLI 28.0.0 build on December 17, 2026 |
| Opening a page drawn by scripts | 2.7 to 3.4 s for the StellarExpert asset list. The idle browser holds 186 MB | Calls through the hosted demo and `docker stats` on December 17, 2026 |
| Publishing a composite of three numbers | 15 to 18 s from the click to the confirmed transaction | Three runs on the hosted demo on December 17, 2026 |

## What is real and what is not

| Real | Simulated, missing or not verified |
|---|---|
| Numbers of any public page or JSON address, found by position, with evidence checks | Pages that ask for a login or refuse automated readers cannot be read, and the reader never disguises itself. Initial chart history is illustrative. |
| Pages drawn by scripts, read through headless Chromium on our server, with the data addresses they load and a picture of the number in place | Content inside frames or shadow DOM is not listed. A data address that needs the page's own cookies or headers cannot be read directly. Nobody is told when a page changes: the owner sees it on the dashboard, and no agent repairs the recipe. |
| Composite oracles, a scale and a change limit per field, and an optional agent, tested with the Codex CLI, that writes the recipe | The hosted demo has no agent. The agent chooses among numbers already found and does not write parsers. Pages that use a space or an apostrophe between thousands are not read. |
| Oracles created in the browser are registered and published on Testnet, and orders are settled there in test XLM | **Simulate payment** uses simulated USDC. A disposable account signs as owner, publisher and payer. Wallet approval and real-money settlement are outside this demo. |
| The publishing service reads managed sources and submits accepted readings with its own Testnet key. | Updates depend on the scheduler and source availability. The contract rejects readings that exceed the configured maximum age. |

**Trust model.** A designated publisher reports the observed value and time. A hash binds the retained text to the reading. It cannot prove that the website served that text or that it was accurate. The contracts check authorization, configured bounds and freshness against ledger time. A reading expires for consumption after three refresh intervals without a new check. While the feed is alive, the rates of its last 12 periods stay payable. Their history is still available subject to Testnet resets and storage restoration. A reading that fails is sorted as changed, blocked or unreachable, and nothing is published in its place.

## Prior work and credits

The [product brief](PRODUCT.md) explains the demo and its limits. The [design system](DESIGN.md) covers the [brand assets](BRAND.md), type, interactions and responsive layout. The globe renders [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land geometry bundled with [world-atlas](https://github.com/topojson/world-atlas) and decoded with [topojson-client](https://github.com/topojson/topojson-client).

[Playwright](https://github.com/microsoft/playwright) (Apache-2.0) drives headless Chromium, from its published container image and with its seccomp profile. The registry and freight logic are original to DataRelay. They use [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT) and the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0). [Reflector](https://github.com/reflector-network/reflector-contract) and [Stellar examples](https://github.com/stellar/soroban-examples) informed the design. The registry exposes a custom data interface. A SEP-40 adapter is a possible future addition.

## License

[MIT](LICENSE)
