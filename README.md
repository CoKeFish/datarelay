# DataRelay

**Turn numbers from public web pages and JSON APIs into oracles for Stellar smart contracts, without writing code.**

[Open DataRelay](https://datarelay-stellar.vercel.app) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Verify on Testnet](#proof-on-testnet) · [Run locally](#run-it-locally)

<!-- TODO: add the demo video link to the line above. -->

[![DataRelay home screen with Create oracle, Try freight and sample feeds](docs/datarelay.png)](https://datarelay-stellar.vercel.app)

Paste an address, pick a number and set how often to check it. DataRelay publishes it to a Soroban registry and keeps it updated on its own. Publish one number or combine up to eight under a single ID. A contract then reads the values and decides when to act.

What you can verify on Stellar Testnet:

- **A contract used a reading and refused to use it twice.** It applied a 62.30% fuel surcharge to a 1,000 XLM order, transferred [623 test XLM](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) and [rejected a second charge](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b) for the same order.
- **An oracle made from a web page updates with nobody watching.** "XLM payments" is read from a page that only a browser can draw. We [published it once](https://stellar.expert/explorer/testnet/tx/7689e09d3d2226bdaf94971e44f71920275c80fe0b2c0d21161c07a4eaf85a1a) from the live demo, and the [service account](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) has published every reading since.

**Stellar Testnet** · [Oracle Registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) · [Freight Consumer](https://stellar.expert/explorer/testnet/contract/CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4)

Built for the [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon) hackathon on Stellar.

## The problem

A carrier invoices a container shipment of 1,000 XLM plus the fuel surcharge of the week. Old Dominion publishes that surcharge on [a public page](https://www.odfl.com/us/en/resources/fuel-surcharge.html). On December 17, 2026 it listed 62.30% for containers and 40.82% for LTL freight. A contract cannot open a web page, so someone has to bring the number on-chain. If that someone takes the LTL row, the order pays 408.20 XLM instead of 623.00, and nothing on-chain says where the number came from or which week it belongs to.

Price oracles do not cover this. They carry asset prices, and most numbers a business depends on are only on a web page: a freight rate, a store price, a reference rate, a measurement. A team that needs one has to write and host its own reader.

## How it works

1. **Paste an address.** Any public HTTPS page or JSON address. DataRelay opens it from its server, finds the numbers in its tables, text and JSON, and suggests up to three. A page that draws its numbers with scripts is opened in a browser on the server, which also lists the data addresses that the page loads.
2. **Pick the numbers.** Type what you want to track to search the rest, or see the whole list. Select up to eight, from one address or from several. On a server with an agent, **Ask AI** picks the number that a sentence describes and proposes its scale, unit and name.
3. **Review.** Check each value against the excerpt of the page it came from. Set its unit and scale, how often to check it and the largest change to accept. Keep several numbers as separate oracles or group them under one ID as a composite oracle.
4. **Create and publish.** The browser registers the rule in the Oracle Registry, and the first reading is published in the same step. The source of the rule is the recipe: the address, where the number is, its decimal mark and its scale, so anyone can repeat the reading. An oracle counts as created only when that reading is on Testnet. Until then it shows as pending, with a retry. From then on the DataRelay service reads the page and publishes by itself, also after you close the page.
5. **A contract reads it.** `get_latest` returns one reading and `get_group_latest` every reading of a composite. A reading expires after three intervals without a new check. If the page changes, blocks the reader or stops answering, nothing is published and the dashboard says which of the three happened.

The [freight consumer](contracts/freight/src/lib.rs) is one example of such a contract. It looks up the rate of the service day, checks the shipment category and the age of the reading, transfers the surcharge and stores a receipt. It rejects a category mismatch, a date outside the rate period, an old or future reading, an invalid amount and an order that was already paid.

## Try it in 2 minutes

The interface comes in English, Spanish and Brazilian Portuguese: choose **EN / ES / PT** in the header. These steps use the English labels. Source excerpts, custom names and contract IDs stay as entered.

### 1. Create an oracle from a web page

1. Open the [live demo](https://datarelay-stellar.vercel.app) and select **Launch app**. Paste `https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html` and select **Suggest data**. DataRelay reads the reference rates of the European Central Bank and opens **Choose your data**, with **See all (57)** under the suggestions: the page had 57 numbers on December 18, 2026.
2. Type `JPY` in **What do you want to track?**, tick the **JPY · Spot** row and select **Review data**. The review shows the value, **Checks passed** and the excerpt of the page under **Source evidence**.
3. Select **Create and publish**. The first time, Friendbot funds a test account. Keep the tab open until the dialog says **Published on Stellar Testnet**, with the number of the oracle and **View transaction**. **View oracle** opens its detail. From then on the DataRelay service refreshes it.

### 2. Watch a contract refuse a bad order

1. On the home page select **Try freight**, or **Launch app → Freight rates**. Keep **Container · ODFL 705** selected, select **Review data** and then **Create and publish**. The rate is read from the page of Old Dominion and published.
2. Select **View oracle → Payments**. The page estimates the surcharge of the order with the Rust rule of the contract: 623.00 XLM for a base of 1,000 test XLM at 62.30%, the rate of the week of December 16, 2026.
3. Choose **Wrong category** and select **Pay on Testnet with test XLM**. The contract answers **Shipment type does not match the selected oracle** and pays nothing. **Expired rate** gets **No published rate covers the service date**.
4. Choose **Valid order** and pay. The page shows **Paid 623.00 test XLM** and a link to the transaction. Pay the same order again and the contract answers **This order was already paid. Duplicate payment blocked.** **Activity** keeps every result.

The secret key of the test account is stored in the local storage of this browser. It controls only worthless Testnet funds. Never send real funds to it.

**Without a network.** The built page also opens from disk, as [Run it locally](#run-it-locally) explains. That copy has five sample oracles and a **Playground** that runs the same Rust rules in WebAssembly with simulated USDC: select **Try demo**, **Simulate payment** and then **Test duplicate payment**. Nothing in it reaches Testnet.

### 3. More to try

- **A page drawn by scripts.** Paste `https://stellar.expert/explorer/public/asset` and select **Suggest data**. A download finds no numbers there, so DataRelay opens the page in a browser on its server. You should see a note saying so and the numbers that the scripts drew. Open **Data this page loads** and select the address that contains `/asset/?` to search every row of the table by name: `XLM price` finds `$._embedded.records[code=XLM].price`.
- **A store price.** Paste `https://store.steampowered.com/app/413150/Stardew_Valley/?cc=co`. The suggestions are the current price of the game in Colombian pesos and, during a sale, its original price and its discount.
- **A composite oracle.** Tick several numbers, or bring some from other pages with **Add numbers from another address**. In the review, tick **Group these values under one ID** and name the group. One transaction registers its members and the group. A member that stops updating leaves a gap, and the others stay readable.
- **Where the number is.** In the detail of an oracle read from a table or from text, **Show where it is on the page** returns a picture of the page as the browser of the server shows it, with the number framed. **See it highlighted on the page** opens the page itself and marks the number, in browsers that support text fragments.
- **A JSON API.** **Launch app → Exchange rates** runs the same steps on [a JSON address](https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP).

## Proof on testnet

### A contract uses a reading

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

The same registry code also powers a weather oracle. Open **Testnet proof → Templates** in the app to inspect both deployments, or [deploy your own](contracts/DEPLOY.md).

### Oracles made from web pages

We created these from the live demo on December 17 and 18, 2026, and did nothing else to them. The DataRelay service signed every publication with its own key.

| Claim | Evidence |
|---|---|
| A page drawn by scripts. A download of the [asset list of StellarExpert](https://stellar.expert/explorer/public/asset) gave no numbers. The browser gave 61, and four data addresses. "XLM payments" is read from the page as drawn | [First publication](https://stellar.expert/explorer/testnet/tx/7689e09d3d2226bdaf94971e44f71920275c80fe0b2c0d21161c07a4eaf85a1a) |
| A whole table from its data address. The composite "Stellar assets" holds the prices of XLM, USDC and AQUA, each found as `$._embedded.records[code=…].price` | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/0d93c06069e5ae593de5ca8d150d7f19d1e8f3c5559bbc157248ecf1a0478fa9) |
| Several addresses under one ID. The composite "Game prices" reads three Steam addresses, and `get_group_latest` returned 59,700, 131,235 and 59,999 COP in one call | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/12eb1fc5cd9e4c057aad20dd61f1093d24e8caef97091d9357dc077451df0386) |
| Updates with nobody on the page. We asked for "XLM payments" once. On December 18, 2026 at 01:10 UTC the service signed [its reading number 21](https://stellar.expert/explorer/testnet/tx/0415ab87937f0f413b5aafcbaa6003e94cab0ecdaff03277fd33113ed1bfd15d) | [Every transaction of the service account](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) |
| Created and published in one step. Oracle number 72, "JPY", comes from the page of the European Central Bank by the steps of [the walkthrough](#1-create-an-oracle-from-a-web-page) | [First publication](https://stellar.expert/explorer/testnet/tx/b8aa847533c50b1c6dac7fb21257597623bd15f3875c459972f4f8f17f63c3da) |
| A payment from the **Payments** page. Oracle number 73 holds the container rate. The contract refused a wrong category and a date outside the rate period, paid 623 test XLM for a valid order and refused to pay it twice | [Rate published](https://stellar.expert/explorer/testnet/tx/4d90cfadd7377e4e8f4b149e0fdd827e21a50c199fcc087738cf0d1ff8a999ca) · [Payment](https://stellar.expert/explorer/testnet/tx/b5f66003017304ff251418957fc14d61c0f20d24f02f66340a1d9caf28c57ec6) |

## Why Stellar

Soroban lets multiple consumers read one versioned observation and enforce their own acceptance rules. The rule is on-chain with the reading: its source says where the number is read, and its hash ties every reading to it. The freight contract looks up the rate of the service day, rechecks it, transfers the surcharge and stores a receipt in one transaction. A failed transfer rolls back the receipt.

### Stellar tools used

| Tool | What it does here | Where in the code |
|---|---|---|
| Soroban SDK | Registry, consumer, typed cross-contract calls and tests | [Rust workspace](contracts/) |
| JS SDK contract client and Friendbot | Register, publish and settle from the browser | [Testnet module](src/testnet.ts) |
| JS SDK contract client on the server | The publishing service signs `publish_batch` with its own key, one transaction at a time | [Service](server/service.ts) |
| OpenZeppelin stellar-access and stellar-contract-utils | Administrator authorization and emergency pause | [Registry](contracts/registry/src/lib.rs) |
| Stellar Asset Contract | Transfers test XLM with payer authorization | [Freight Consumer](contracts/freight/src/lib.rs) |
| Stellar CLI and JS SDK | Build, deploy, publish and inspect transactions | [Demo](scripts/testnet.mjs) · [Verifier](scripts/verify-testnet.mjs) |

## How it differs

| Alternative | What it solves | What is missing for this case |
|---|---|---|
| [Reflector](https://github.com/reflector-network/reflector-contract) | Asset price oracles | The number in this case is a rate on the page of a carrier, not the price of an asset. The freight case also binds a web extraction rule, shipment type, service period and excerpt hash to an order. |
| A scraper and a publishing script of your own | Any number, for one team | Code to write, host and keep alive for each number, and a consumer cannot see what was read or from where. |

## How a page is read

**Finding the number**

- The address must be public HTTPS, with no login, port or credentials. The server never connects to a private network and reads at most 2 MB.
- A number is found again by where it is, never by its value: a table cell by caption, row label and column, a number in text by the words around it, and a JSON field by its path. Listing and reading share [one code path](server/page.ts).
- In a JSON list, a row is found by one of its own values, such as `[code=XLM]`, and not by its position. The list can change order or length and the recipe still reads the same row. If that name disappears or repeats, the reading is withheld.
- Each page writes numbers its own way. The recipe keeps the decimal mark of the page, taken from its declared language, so `89.900` on a page in Spanish is 89,900. **Scale** turns cents into units. Numbers need at most six decimal places.
- [Five presets](src/sources.ts) with reviewed parsers also carry the dates a freight rate applies to.
- **Suggest data** ranks the numbers by rules, with no model. It puts first the numbers that carry a unit, a price or a rate, and last the ones that look like an identifier or a timestamp. A description searches the names, the units and the words around every number found. The ranking only orders the list: values and positions come from the page.
- On a Steam store page, each edition gives its current price and, during a sale, its original price and its discount. A price is accepted only when the amount in the data of the page agrees with the amount on screen. It is found again by the package ID and the currency, so a sale, another display language or a new order of editions does not move it. A missing or ambiguous offer withholds the reading.
- **Ask AI** is optional and appears on a server with an agent. It writes the recipe for the number that a sentence describes: which number, its scale, its unit and its name. The owner still reviews it. The agent is a command that reads a prompt on standard input (`DATARELAY_AUTHOR`) or a chat completions endpoint (`DATARELAY_AI_URL`, `DATARELAY_AI_MODEL` and, when needed, `DATARELAY_AI_KEY`). It gets the request, an excerpt of the page and up to 200 of the numbers found, and it can only point at one of them. It cannot supply the value. In our check on December 18, 2026, the Codex CLI answered "precio actual" on a Steam store page in 9 seconds with the current price in COP.

**Pages drawn by scripts**

- A page that draws its numbers with scripts gives none to a download. On a server with a browser, DataRelay then opens it in headless Chromium and lists what the scripts drew. The recipe records it as `via=browser`, so every refresh opens the page the same way.
- **Data this page loads** lists the JSON addresses that the page requested while it opened. A table that shows a few rows at a time gets all of them from one of these addresses, so reading the address gives every row and needs no browser afterwards.
- The browser says it is headless Chromium and does not try to pass as a person. A site that refuses automated readers stays unread.

**Keeping it updated**

- **Refresh every** sets the interval from 5 minutes to 24 hours. The service checks which readings are due when it wakes. A reading stays valid for three intervals. See [scheduling](docs/hosting.md#publish-the-site) for hosting limits.
- **Largest change accepted** is 25% of the first value unless the owner chooses otherwise. A price in a sale needs **Any change**.
- A reading that fails says why: **Page changed**, **Site blocked** or **No answer**. When the page changed, **Find the number again** starts a new recipe for the same address.

## Architecture

```mermaid
flowchart LR
    P[Any public page or JSON] --> RD["Guarded reader<br>numbers by position"]
    P -->|Drawn by scripts| BR["Headless Chromium<br>own container, behind a gate"]
    BR --> RD
    RD --> W["Workspace in the browser<br>React and Rust rules in WebAssembly"]
    AG[Optional agent] -.->|Writes the recipe| W
    W -->|Test account registers and pays| R[Oracle Registry]
    RD --> S["Publishing service<br>own key, wakes every 5 minutes"]
    S -->|publish_batch| R
    R -->|Versioned reading| H[Freight Consumer]
    H -->|Authorized surcharge| T[Stellar Asset Contract]
```

Not drawn: the five presets with [reviewed parsers](server/extract.ts), the [GitHub Actions schedule](.github/workflows/update-oracles.yml) that wakes the service as a backup, and the [scripts](scripts/) that install a project from a JSON template with the Stellar CLI. [Where things are](docs/architecture.md) says which folder does what.

## Run it locally

Tested with Node.js 22.22.0, npm 10.9.4, Rust 1.95.0 and rustup. Run these commands from the project root.

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

Open the local URL printed by Vite. No environment variables are required. The optional ones are listed in [.env.example](.env.example). After editing Rust, restart the dev command to rebuild the embedded module.

Run the linter and tests, type-check, build and serve the single-file app with web readings enabled.

```bash
npm run lint
npm test
npm run build
npm run preview
```

For offline use, open `dist/index.html` directly in a modern browser. That copy has five built-in samples and the **Playground**, which simulates payments in USDC. Nothing in it reaches Testnet.

### Build and verify the contracts

Use Stellar CLI 28.0.0 for the WASM build. The browser module and the Soroban contracts use separate targets.

```bash
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
npm run testnet:verify
```

### Put it online

`npm run site:deploy` publishes the page and its API to a function host. `npm run server:build` writes a standalone server that runs anywhere with Node 22.19 or newer, and [deploy/compose.yml](deploy/compose.yml) adds the browser in a second container. The live demo is a static page that forwards its API to such a server, because a function cannot run a browser. [Hosting DataRelay](docs/hosting.md) has the steps, the variables and the scheduling limits.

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

| What | Result | How it was measured |
|---|---|---|
| Creating and publishing one oracle from the browser | 11 s for a freight rate and 19 s for a web page, from the click to **Published on Stellar Testnet** | Two runs on the hosted demo on December 18, 2026 |
| Publishing a composite of three numbers | 15 to 18 s from the click to the confirmed transaction | Three runs on the hosted demo on December 17, 2026 |
| Fee to publish | 0.092 to 0.093 test XLM for one reading, and 0.275 for a composite of three in one transaction | `fee_charged` of the publications of the service, read from Horizon on December 18, 2026 |
| A 5-minute oracle left alone | One publication every 5 minutes: 01:00:45, 01:05:45 and 01:10:45 UTC. Before the service counted a feed as due slightly early, it was one every 10 minutes | Transactions of the service account, read from Horizon on December 18, 2026 |
| A publish request that arrives while the service runs its round | 4 of 4 published, in 14 to 19 s. Before the service signed one transaction at a time, the same test was refused | A local copy of the server with its clock fired without pause, on December 18, 2026 |
| A round with nothing due, over the 60 oracles of the registry | 2.2 to 2.7 s | Two calls to `POST /api/tick` on a local copy, on December 18, 2026 |
| Opening a page drawn by scripts | 2.7 to 3.4 s for the StellarExpert asset list. The idle browser holds 186 MB | Calls through the hosted demo and `docker stats` on December 17, 2026 |
| Cost of creating the registry | 29.78 test XLM, mostly 30 days of storage for its code | Simulation on Testnet on December 17, 2026 |
| Rust tests | 17 contract tests and 3 rule tests passed | `npm run contracts:test` on December 17, 2026 |
| TypeScript tests | 75 passed, including locale handling, suggestions and repeat payments | `npm test` on December 18, 2026 |
| Optimized WASM | 22,185 bytes registry and 11,022 bytes consumer | Stellar CLI 28.0.0 build on December 17, 2026 |

## What is real and what is not

| Real | Simulated, missing or not verified |
|---|---|
| Numbers of any public page or JSON address, found by position, with evidence checks | Pages that ask for a login or refuse automated readers cannot be read, and the reader never disguises itself. **Suggested data** is a ranking by rules: on a page with many similar numbers, such as a table of rates, the first three can miss the one you want, and the search finds it. Store prices are recognized on Steam store pages only, and a page behind an age check shows none. |
| Pages drawn by scripts, read through headless Chromium on our server, with the data addresses they load and a picture of the number in place | Content inside frames or shadow DOM is not listed. The picture is cut around the number, so the first column of a very wide table can fall outside it. A data address that needs the page's own cookies or headers cannot be read directly. Nobody is told when a page changes: the owner sees it on the dashboard, and no agent repairs the recipe. |
| Composite oracles, a scale and a change limit per field, and an optional agent, tested with the Codex CLI, that writes the recipe | The hosted demo has no agent. The agent chooses among numbers already found and does not write parsers. The chat completions endpoint was tested against a local stand-in, not against a hosted model. Pages that use a space or an apostrophe between thousands are not read. |
| Oracles created in the browser are registered and published on Testnet, and orders are settled there in test XLM | The copy that opens from disk has samples and simulates payments in USDC. On the website every oracle and every payment is on Testnet. A disposable account signs as owner, publisher and payer. Wallet approval and real-money settlement are outside this demo. |
| The publishing service reads managed sources and submits accepted readings with its own Testnet key. | Updates depend on the scheduler and source availability. The service follows the 200 newest oracles of the registry. An older one stops being refreshed, and its readings expire. The contract rejects readings that exceed the configured maximum age. |

**Trust model.** A designated publisher reports the observed value and time. A hash binds the retained text to the reading. It cannot prove that the website served that text or that it was accurate. The contracts check authorization, configured bounds and freshness against ledger time. A reading expires for consumption after three refresh intervals without a new check. While the feed is alive, the rates of its last 12 periods stay payable. Their history is still available subject to Testnet resets and storage restoration. A reading that fails is sorted as changed, blocked or unreachable, and nothing is published in its place.

## Design decisions

Newest first. A reversed decision gets a new row instead of losing its old one.

| Date | Decision | Why | What we discarded |
|---|---|---|---|
| 2026-12-18 | On the website, create and publish in one step. Samples and the payment simulator stay only in the copy that opens from disk. | An oracle that lived only in the browser looked finished, and no contract could read it. Now an oracle counts as created when its first reading is on Testnet, and a failed publication stays pending with a retry. | Separate steps to approve and to publish. Starter samples and simulated payments next to real ones. |
| 2026-12-18 | Suggest up to three numbers by [rules](src/suggestions.ts) and search the rest by description, with no model. | A page gives dozens of numbers and its owner wants one or two. Rules answer at once and work on the hosted demo, which has no agent. | Asking a model for every page. Showing the whole list first. |
| 2026-12-18 | Find a store price by [package and currency](server/page.ts). | A store writes prices in another number format than the text around them, and a sale or another display language moves them. The package ID stays. | Finding the price by the words around it. |
| 2026-12-18 | The service signs one transaction at a time, and a request that waited behind a round gets what the round just published. | A round and a publish request from the page sign with [the same key](server/service.ts). Built at once, both took the same sequence number, and the page showed a refusal for a reading that was in fact published. | Retrying after the network refuses. A second key for requests. |
| 2026-12-18 | Look at the 200 newest oracles in each round, 20 at a time, and hold the signing turn only while publishing. | With 40, ten more oracles would have left the examples of this page without updates. Looking and reading take most of a round and need no key. | Following every oracle ever registered, which lets strangers grow the work without limit. |
| 2026-12-18 | Count a feed as due up to a minute before its interval ends, or a tenth of the interval if that is shorter. | The clock wakes the service at the interval itself and a round spends seconds reading, so the last check always looked too recent. A 5-minute oracle was refreshed every 10. | A faster clock for every feed. |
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

## Prior work and credits

The [product brief](PRODUCT.md) explains the demo and its limits. The [design system](DESIGN.md) covers the [brand assets](BRAND.md), type, interactions and responsive layout. The globe renders [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land geometry bundled with [world-atlas](https://github.com/topojson/world-atlas) and decoded with [topojson-client](https://github.com/topojson/topojson-client).

[Playwright](https://github.com/microsoft/playwright) (Apache-2.0) drives headless Chromium, from its published container image and with its seccomp profile. The registry and freight logic are original to DataRelay. They use [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT) and the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0). [Reflector](https://github.com/reflector-network/reflector-contract) and [Stellar examples](https://github.com/stellar/soroban-examples) informed the design. The registry exposes a custom data interface. A SEP-40 adapter is a possible future addition.

## License

[MIT](LICENSE)
