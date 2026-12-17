<!--
Keep this file current: update it in the same commit as any major change or design decision.
TODO marks what is still unwritten. When a section is done, delete its TODO and its comment.
Describe only what works today. Anything else goes under "What is real and what is not".
Delete the sections that do not apply.
-->

# DataRelay

> Create a web oracle without code, publish it to Stellar Testnet and let a contract decide whether its freight surcharge applies to an order.

**Reusable Soroban oracle template, deployed on Stellar Testnet.** The freight project publishes three readings together and settles a surcharge through an independent consumer. The weather project uses the same registry binary alone. Select **Testnet proof → Templates** to inspect the recorded deployments and export a configuration. Oracles created in the browser are published to the same freight registry with a disposable Testnet account, without a wallet.

| | |
|---|---|
| Live demo | TODO |
| Demo video | TODO |
| Testnet deployment | [Registry](https://stellar.expert/explorer/testnet/contract/CDOHFJITMCMQIERZEMH6DV2G5LR7LV4QBV4TEIFKQU7OHR5DX5ECFKQ2) · [Consumer](https://stellar.expert/explorer/testnet/contract/CAKFTKKBBQTGRZOUZACTBHYQXSNI75I5PDOKPAYUXENDEYY5EJLQ6NH2) |

Built for the [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon) hackathon on Stellar.

## The problem

The [Old Dominion fuel surcharge page](https://www.odfl.com/us/en/resources/fuel-surcharge.html) lists rates for multiple kinds of shipments. A consumer that picks the first percentage can apply an LTL rate to a container order or use a rate for the wrong week. The demo checks the shipment category and service date separately from the age of the reading.

## How it works

1. Choose one or more preset fields or paste a public JSON API URL. [The source catalog](src/sources.ts) includes Old Dominion, EIA, Coinbase, the European Central Bank and Open-Meteo.
2. Preview the value, units and evidence. A web reading includes a SHA-256 hash of the extracted evidence.
3. Approve the reading and refresh interval. The dashboard checks active feeds while the page is open. A failed check retains the last accepted reading and blocks consumption until a successful retry.
4. Select **Publish to Testnet**. The browser registers the rule and publishes the reading. Later refreshes publish a new sequence while the page is open.
5. In Playground, the Rust rule that the contract uses calculates the surcharge. The simulation rejects a category mismatch, a date outside the rate period, an unavailable oracle, an old or future reading, an invalid amount or a previously paid order ID. **Pay on Testnet** sends the same order to the deployed freight contract.

## Try it in 2 minutes

Select a sample feed on the home page to open its source. The Stellar postmark opens the recorded Testnet proof. **How it works** walks through the freight example. Drag the globe to rotate it or pause it with the motion control. **Try demo** opens the payment playground. **Launch app** opens the workspace. Bookmark `#oracles`, `#activity` or `#playground` to return directly.

1. [Start the app locally](#run-it-locally) and select **Launch app → Freight rates**. Keep **Container · ODFL 705** selected.
2. Enable **Use a built-in sample** for a repeatable demo. Leave it unchecked to fetch the publisher's page instead.
3. Select **Preview reading**, **Approve & create**, then **Test in Playground**.
4. Try **Wrong category** and **Expired rate**. Press **Simulate payment** for each to log the rejection in **Activity**.
5. Choose **Valid order**. With the sample rate of 62.30% and a 1,000 USDC base, the surcharge is 623.00 USDC. Simulate it and select **Test duplicate payment**. A second payment is blocked.

### Publish and pay on Testnet

1. Select **Launch app → Freight rates** again and leave the sample option off. Preview, approve and create the oracle.
2. Select **Publish to Testnet**. The first time, Friendbot funds a test account and the browser sends two transactions. It took 16 seconds in our check on December 17, 2026.
3. Select **Test in Playground**, choose **Wrong category** and then **Pay on Testnet with test XLM**. The contract refuses it.
4. Choose **Valid order** and pay. The result links to the transaction. Paying again shows the duplicate rejection of the contract.

The test account's secret key is stored in this browser's local storage. It controls only worthless Testnet funds. Never send real funds to it.

**Docs → Reset sandbox** restores the five sample oracles and clears local history and payment records.

### Try a JSON API

Select **Launch app → JSON API → Inspect API**. The [exchange rate example](https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP) preselects `$.rates.EUR` and `$.rates.GBP`. Review the values, edit their names or units and select **Create 2 oracles**. Each has its own history and status. Concurrent refreshes of the same endpoint share a request.

- Custom APIs require a public HTTPS GET endpoint serving JSON with browser access (CORS). Requests go directly from the browser. Credentials and redirects are disabled. Never paste secret URLs. Approved URLs are stored locally.
- The picker lists up to 100 numeric fields, including decimal strings, within 12 levels of nesting and a 1 MB response. Select up to eight at once. Values must be within ±9 billion and have at most six decimal places.
- Each oracle tracks a fixed path. Array positions follow their index even if the API reorders items. Units are user labels, converted to a contract symbol when published. A missing path, changed type or a change above 25% of the first approved value blocks that field. The local checks cannot detect changes in the meaning of a field.

## Proof on testnet

The [recorded run](contracts/deployments/settlement.json) used fresh Friendbot-funded accounts on December 17, 2026. The publisher and payer were distinct from the registry owner. The owner received the demonstration payment. All balances in the JSON file are in stroops (10,000,000 per XLM).

| Claim | Evidence |
|---|---|
| Deploy Oracle Registry | [CDOHFJITMCMQIERZEMH6DV2G5LR7LV4QBV4TEIFKQU7OHR5DX5ECFKQ2](https://stellar.expert/explorer/testnet/tx/51871dac27c6073d22c7ee0e8f5e6ac1a63de333a5e6d2edf8f2903c0e8450af) |
| Deploy Freight Consumer with the registry and native XLM token | [CAKFTKKBBQTGRZOUZACTBHYQXSNI75I5PDOKPAYUXENDEYY5EJLQ6NH2](https://stellar.expert/explorer/testnet/tx/6c91190b0fe5747dc4dc5b27c65de179e0df476fb5c400a0ad45ca449314883d) |
| Install three named rules in one transaction | [Installation](https://stellar.expert/explorer/testnet/tx/059cf78df8243ed13155cf0577614a96000577fe5ff6b252cd2e951e11b65a79) · [Initial publication](https://stellar.expert/explorer/testnet/tx/d3f1c418b024219ee24601816163038fe490a38b9e5eb1735a27832f369941ac) |
| Deploy the same registry for temperature alone | [CBRQPDDAWFKJCUJOMXB3NPW4ZX3VKISYPLAGTNOJY5XK36D2TVLDTSQ4](https://stellar.expert/explorer/testnet/contract/CBRQPDDAWFKJCUJOMXB3NPW4ZX3VKISYPLAGTNOJY5XK36D2TVLDTSQ4) · [Publication](https://stellar.expert/explorer/testnet/tx/3a69a1795e7afbb47e421ac97085cda55f6dd22d0fa6e0335bd5ad6aa99e0222) |
| Publish container 62.30%, LTL 40.82% and US diesel 5.015 USD/gal | [Batch in ledger 6299962](https://stellar.expert/explorer/testnet/tx/9e9d8ba49716bcee36a1668ad93394d6c15cc871a7688ab01692b3075cb4c5d0) |
| Transfer the 623 XLM surcharge on a 1,000 XLM base | [Settlement in ledger 6299996](https://stellar.expert/explorer/testnet/tx/68d4cd10c289c43b76e33b61ec1e966f7a3c63605247389186b795ad65316b07) |
| Reject the same order under a new transaction sequence, error 101 | [Failed retry in ledger 6299997](https://stellar.expert/explorer/testnet/tx/787d2ecdcc8bbb4bd0bcc758cc1fe757e94bb7805be0cfcb12bc2086f5450e9b) |

Wrong category (105) and out-of-period (110) were rejected during RPC simulation. The duplicate was also submitted to the ledger. The recipient balance stayed at 10,615.7340544 test XLM after the retry. Failed transactions can still cost the payer network fees.

## Why Stellar

Soroban lets multiple consumers read one versioned observation and enforce their own acceptance rules. The freight contract rechecks the observation, transfers the surcharge and stores a receipt in one transaction. A failed transfer rolls back the receipt.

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
    G[Public JSON API] -->|Browser GET| C
    C <--> D[Shared Rust rules via WebAssembly]
    C -->|Test account registers, publishes and pays| R[Oracle Registry]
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
| [server/extract.ts](server/extract.ts) | Reviewed parsers for the fixed publishers. |
| [scripts](scripts/) | Install, publish, verify and test a project from a template. |

## Design decisions

<!-- Newest first. If a decision is reversed, add a new row that says so instead of deleting the old one. -->

| Date | Decision | Why | What we discarded |
|---|---|---|---|
| 2026-12-17 | Keep one [payment rule](crates/core/src/lib.rs) for the contract and the simulator, with the same error codes. | The two former copies disagreed on the maximum age of a reading. | Testing two implementations against each other. |
| 2026-12-17 | Publish from the browser with a disposable Testnet account. | Anyone can create an oracle and see a contract use it without installing a wallet. | Keeping a publisher key on the server. Requiring a wallet extension for a Testnet demo. |
| 2026-12-17 | Give the courier a letter and put the Testnet receipt behind a postmark. | Tie the identity to the journey of a reading. Keep simulations clearly labeled. | A decorative globe as the main identity. |
| 2026-12-17 | Render the globe locally with a 3D projection on Canvas. | Keeps the demo self-contained and usable offline. | Remote tiles or a required WebGL context. |
| 2026-12-17 | Reuse compiled WASM, deterministic per-project addresses and owner-scoped feed names. | A retry recovers the same contracts and history without storing private keys in the application. | Redeploying for every reading or adding a factory contract. |
| 2026-12-17 | Share one registry across feeds and keep the consumer independent. | A payer pins a specific version, sequence, rule hash and spending cap. | One deployment per feed and a price-only schema. |
| 2026-12-17 | Pin Soroban SDK 28.0.0 for the two contracts. | The published OpenZeppelin 0.8.0 crates depend on SDK 28. Both binaries ran on protocol 30. | Mixing SDK 30 host types with SDK 28 dependencies. |
| 2026-12-17 | Inspect [public JSON APIs](src/api.ts) directly in the browser. | A single response can feed independently monitored fields while the server stays restricted to known publishers. | A server proxy for arbitrary URLs. |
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

### Deploy from a template

The [deployment guide](contracts/DEPLOY.md) covers the [freight](contracts/templates/bridge.json) and [weather](contracts/templates/weather.json) templates. The first four commands below validate the default project, prepare two dedicated Testnet identities in the OS credential store, install the contracts and verify their state. Publishing again advances the observations. No settlement occurs during deployment.

```bash
npm run oracle:plan
npm run oracle:setup
npm run oracle:deploy
npm run oracle:verify
npm run oracle:publish
```

To create a separate market data project, run `npm run oracle:init -- markets xlm eur`, review the new JSON, then use `npm run oracle:deploy -- contracts/templates/markets.json`. CLI deployment supports the seven reviewed fields. Arbitrary JSON API URLs are read and published only from the browser.

`npm run oracle:smoke` tests the installed default freight project with a fresh Friendbot-funded payer. It sends a test XLM payment and an intentionally rejected duplicate. It requires a fresh published rate. Verify its receipt with `npm run testnet:verify -- .stellar/deployments/settlement.json`.

The read-only verifier compares the recorded deployment hashes, registry calls, evidence, payment and failed retry with Stellar RPC. RPC transaction retention and Testnet resets limit how long independent verification is possible.

For a separate disposable demo, run `npm run testnet:demo`. This command publishes current web extracts and test transactions publicly, including one deliberately failed duplicate. It uses only Testnet, requests Friendbot funding and keeps signing keys in memory for the duration of the process. It writes a new report to `dist/testnet-proof.json`. Run `npm run testnet:verify -- dist/testnet-proof.json` before the next web build clears that directory. The dashboard displays the recorded template deployments and settlement. The [original demo receipt](contracts/testnet-proof.json) remains available separately. See the [contract guide](contracts/README.md) for authorization, storage and timing rules.

## Measured results

<!-- Our own measurements only: fees, time, limits. Say how and when each one was taken. -->

| What | Result | How it was measured |
|---|---|---|
| Rust tests | 11 contract tests and 3 rule tests passed | `npm run contracts:test` on December 17, 2026 |
| TypeScript tests | 23 passed | `npm test` on December 17, 2026 |
| Optimized WASM | 17,941 bytes registry and 10,313 bytes consumer | Stellar CLI 28.0.0 build on December 17, 2026 |

## What is real and what is not

| Real | Simulated, missing or not verified |
|---|---|
| Preset HTML, XML and JSON extraction, custom public JSON APIs, evidence checks and a local refresh schedule | Initial chart history is illustrative. AI rule generation, Firecrawl and a hosted scheduler are pending. Publication stops when the page closes. |
| Oracles created in the browser are registered and published on Testnet, and orders are settled there in test XLM | **Simulate payment** uses simulated USDC. A disposable account signs as owner, publisher and payer. Wallet approval and real-money settlement are outside this demo. |
| Two deployed contracts and scripts that read live pages and transfer test XLM | The recorded contracts were built before the payment rule moved to the shared crate. The current build passed the same test with throwaway accounts, but the recorded addresses still run the previous binary. `oracle:verify` reports that difference after a local build. |

**Trust model.** A designated publisher reports the observed value and time. A hash binds the retained text to the reading. It cannot prove that the website served that text or that it was accurate. The contracts check authorization, configured bounds and freshness against ledger time. The freight readings expire for consumption after one hour, and weather readings after 30 minutes. Their history is still available subject to Testnet resets and storage restoration.

## Prior work and credits

See the [brand guide](BRAND.md) for the symbol, type and motion system. The globe renders [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land geometry bundled with [world-atlas](https://github.com/topojson/world-atlas) and decoded with [topojson-client](https://github.com/topojson/topojson-client).

The registry and freight logic are original to DataRelay. They use [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT) and the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0). [Reflector](https://github.com/reflector-network/reflector-contract) and [Stellar examples](https://github.com/stellar/soroban-examples) informed the design. The registry exposes a custom data interface. A SEP-40 adapter is a possible future addition.

## License

[MIT](LICENSE)
