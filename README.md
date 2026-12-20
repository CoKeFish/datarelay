# DataRelay

**Turn numbers from public web pages and JSON APIs into oracles for Stellar smart contracts, without writing code.**

[Open DataRelay](https://datarelay-stellar.vercel.app) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Verify on Testnet](#proof-on-testnet) · [Run locally](#run-it-locally)

<!-- TODO: add the demo video link to the line above. -->

[![DataRelay home screen with Create oracle, Try an example and sample feeds](docs/datarelay.png)](https://datarelay-stellar.vercel.app)

**For teams building on Stellar whose contract needs a number that only a web page publishes:** a carrier's surcharge, a central bank's rate, a store price. Today each of those takes a reader that someone writes and hosts.

Paste an address, pick a number and set how often to check it. DataRelay publishes it to a Soroban registry and keeps it updated on its own. Publish one number or combine up to eight under a single ID. A contract then reads the values and decides when to act.

What you can verify on Stellar Testnet:

- **Oracles made from web pages, updated with nobody watching.** A [page that only a browser can draw](https://stellar.expert/explorer/testnet/tx/7689e09d3d2226bdaf94971e44f71920275c80fe0b2c0d21161c07a4eaf85a1a), a [table of asset prices](https://stellar.expert/explorer/testnet/tx/0d93c06069e5ae593de5ca8d150d7f19d1e8f3c5559bbc157248ecf1a0478fa9), [store prices from three addresses](https://stellar.expert/explorer/testnet/tx/12eb1fc5cd9e4c057aad20dd61f1093d24e8caef97091d9357dc077451df0386) and a [list of exchange rates](https://stellar.expert/explorer/testnet/tx/dbfc6386c08393d4f7bff1190388c718b2cb325232544897b48b8ae56949ad5e). We published each once from the live demo, and the [service account](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) has published every reading since.
- **A contract that uses a reading.** Our example pays the fuel surcharge of a freight order: it transferred [623 test XLM](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) and [rejected a second charge](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b) for the same order.
- **A deposit that pays for an oracle's updates.** The cost of its next readings, priced with [Reflector](https://reflector.network), waited in a [Trustless Work escrow](https://stellar.expert/explorer/testnet/contract/CAXM4UHW7GYBJJNHRS4FV6A25FLRSOPTJPQLIKQZPUHLBLGAYI3RJQVK). The payer [approved the first part](https://stellar.expert/explorer/testnet/tx/ab1c55a59d21844f82b7c8bfe7da66de2000d270b4e8fe9e37da14d8c133495a) once its readings were published, the service [was paid](https://stellar.expert/explorer/testnet/tx/0464536b1efbd6a44069a1c9541a21c87acb8b239c7617e08b3aa80332f02152), and the payer [took back the rest](https://stellar.expert/explorer/testnet/tx/492232eb92610b24e57e96cd67ed454c5158a34eb819abab50c6155ac9d20176).

**Stellar Testnet** · [Oracle Registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) · [Example consumer contract](https://stellar.expert/explorer/testnet/contract/CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4)

Built for the [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon) hackathon on Stellar.

## The problem

A smart contract cannot open a web page. Yet most numbers a business depends on are published only there:

- the reference exchange rates of a central bank, in a table of 29 rows;
- the price of a product in a store, in the currency of one country;
- the statistics of a network, on a page that draws them with scripts;
- the fuel surcharge of a carrier, with one row for each kind of shipment and a new value every week.

Price oracles do not cover these: they carry asset prices. A team that needs any other number has to write and host its own reader, and nothing on-chain then says where the number came from or which row it was.

The row matters. On December 17, 2026 one carrier listed 62.30% for containers and 40.82% for other freight [on the same page](https://www.odfl.com/us/en/resources/fuel-surcharge.html). An order of 1,000 XLM pays 623.00 with the right row and 408.20 with the wrong one. That case is our example of a contract that reads an oracle. The oracles themselves come from any page.

## How it works

1. **Paste an address.** Any public HTTPS page or JSON address. DataRelay opens it from its server and shows its tables and the numbers that stand out. A page that draws its numbers with scripts is opened in a browser on the server.
2. **Pick the numbers.** Tick rows of a table, type what you want to track, or open the full list. Select up to eight, from one address or several. On a server with an agent, **Ask AI** picks the number that a sentence describes.
3. **Review.** Check each value against the excerpt of the page it came from. Set its unit, how often to check it and the largest change to accept, and see how often an unchanged value is confirmed and what the fees would be if every check were published. Keep the numbers as separate oracles or group them under one ID.
4. **Create and publish.** The DataRelay service registers the rule in the Oracle Registry and publishes the first reading in one step. You need no account and no key: it is a public oracle that anyone can read. Signed in with a passkey, your own wallet owns it instead. The rule holds the recipe, which is the address and where the number is, so anyone can repeat the reading. From then on the service reads the page and publishes by itself.
5. **A contract reads it.** `get_latest` returns one reading and `get_group_latest` every reading of a composite. The service publishes a change when it sees one and [confirms an unchanged value](docs/reading.md#publication-schedule) before the last reading expires. If the page changes, blocks the reader, stops answering or disagrees with a second source it is compared with, nothing is published and the dashboard says which happened.
6. **Anyone can pay for its updates.** A deposit in test USDC covers the network fees of the next publications, priced with [Reflector](https://reflector.network). It waits in a [Trustless Work](https://www.trustlesswork.com) escrow and is paid in parts: the service says when the readings of a part are on the registry, and the payer approves. The payer can take back what is left at any time, without the service.

The [freight consumer](contracts/freight/src/lib.rs) is one example of such a contract. It looks up the rate of the service day, checks the shipment category and the age of the reading, transfers the surcharge and stores a receipt. It rejects a category mismatch, a date outside the rate period, an old or future reading, an invalid amount and an order that was already paid.

## Try it in 2 minutes

The interface comes in English, Spanish and Brazilian Portuguese: choose **EN / ES / PT** in the header. These steps use the English labels. Source excerpts, custom names and contract IDs stay as entered.

### 1. Create an oracle from a web page

1. Open the [live demo](https://datarelay-stellar.vercel.app) and select **Try an example**. It opens the reference rates of the European Central Bank, the same as pasting `https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html` after **Launch app** and selecting **Suggest data**. DataRelay shows the table of the page under **Tables and lists**: **Euro foreign exchange reference rates · Spot · 29 rows** on December 18, 2026.
2. Tick the **JPY** row and select **Review data**. To reach another currency, select **Show all 29 rows** or type its code in **What do you want to track?**. The review shows the value, **Checks passed** and the excerpt of the page under **Source evidence**.
3. Select **Create and publish**. The dialog follows the three steps, **Prepare**, **Register** and **First reading**. Keep the tab open until it says **Published on Stellar Testnet**, with the number of the oracle and **View transaction**. **View oracle** opens its detail. From then on the DataRelay service refreshes it.

### 2. Watch an example contract use a reading

Any contract can read an oracle. This example pays the fuel surcharge of a freight order and refuses the orders it should not pay.

1. Open **Payments** in the app and select **Use the public container rate**. In about 10 seconds the page has the rate that the service keeps on Testnet, read from the page of a carrier, and an order ready to pay: 623.00 XLM of surcharge for a base of 1,000 test XLM at 62.30%, the rate of the week of December 16, 2026.
2. Choose **Wrong category** and select **Pay on Testnet with test XLM**. The contract answers **Shipment type does not match the selected oracle** and pays nothing. **Expired rate** gets **No published rate covers the service date**.
3. Choose **Valid order** and pay. The page shows **Paid 623.00 test XLM** and a link to the transaction. Pay the same order again and the contract answers **This order was already paid. Duplicate payment blocked.**

Paying needs a key, so the page keeps a test account in the local storage of this browser. It controls only worthless Testnet funds. Never send real funds to it.

**Without a network.** The built page also opens from disk, with five sample oracles and a **Playground** that simulates payments in USDC with the same Rust rules. Nothing in it reaches Testnet.

### 3. More to try

- **An oracle of your own.** **Sign in → Create a passkey** creates a wallet on Testnet. With **Make it mine** ticked, the oracles you create belong to it.
- **Pay for an oracle's updates.** In **Explore**, select an oracle that DataRelay keeps updated and, under **Pay for its updates**, select **Deposit**. The Testnet account of your browser gets its test USDC by itself. For a deposit of 12 publications, the first part shows **Delivered** after three new ones: **Approve** pays it, and **Take back what is left** returns the rest.
- **Every oracle, without creating one.** **Explore** lists the registry: each piece of data once, with its value, owner and the line a contract uses to read it.
- **A page drawn by scripts.** Paste `https://stellar.expert/explorer/public/asset`. A download finds no numbers, so DataRelay opens the page in a browser on its server and lists the data addresses behind it.
- **A store price.** Paste `https://store.steampowered.com/app/413150/Stardew_Valley/?cc=co` for the current price in Colombian pesos.
- **A whole list in one oracle.** Paste `https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,JPY` and choose **Select all**: one transaction registers the three rates under the name of the list.
- **A page that cannot be read.** Paste `weather.com` and choose a city: DataRelay offers the temperature from [Open-Meteo](https://open-meteo.com/) instead, and can compare it with [MET Norway](https://api.met.no/weatherapi/locationforecast/2.0/documentation) on every read, withholding a value it cannot confirm within 3 °C. `flashscore.com` gets final scores from [OpenLigaDB](https://www.openligadb.de/). The source of an existing oracle never changes. [Source selection and checks](docs/reading.md#alternative-sources).
- **A popular page.** Paste `google.com/finance/quote/USD-COP` for the latest published Colombian TRM or the daily Frankfurter rate, `coingecko.com/en/coins/stellar` for a spot price, or `github.com/stellar/stellar-core` for repository activity. The page names the provider of each number. [Supported pages](docs/reading.md#popular-pages).
- **A number that was not suggested.** **Not here? See all numbers** lists every number found, in the order of the page.

## Proof on testnet

### Oracles made from web pages

We created these from the live demo on December 17 and 18, 2026, and did nothing else to them. The DataRelay service signed every publication with its own key.

| Claim | Evidence |
|---|---|
| A page drawn by scripts. A download of the [asset list of StellarExpert](https://stellar.expert/explorer/public/asset) gave no numbers. The browser gave 61, and four data addresses. "XLM payments", which **Explore** lists as **XLM stellar.org · Payments**, is read from the page as drawn | [First publication](https://stellar.expert/explorer/testnet/tx/7689e09d3d2226bdaf94971e44f71920275c80fe0b2c0d21161c07a4eaf85a1a) |
| A whole table from its data address. The composite "Stellar assets" holds the prices of XLM, USDC and AQUA | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/0d93c06069e5ae593de5ca8d150d7f19d1e8f3c5559bbc157248ecf1a0478fa9) |
| Several addresses under one ID. The composite "Game prices" reads three Steam addresses, and `get_group_latest` returned the three prices in one call | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/12eb1fc5cd9e4c057aad20dd61f1093d24e8caef97091d9357dc077451df0386) |
| Updates with nobody on the page. We asked for "XLM payments" once. On December 18, 2026 at 01:10 UTC the service signed [its reading number 21](https://stellar.expert/explorer/testnet/tx/0415ab87937f0f413b5aafcbaa6003e94cab0ecdaff03277fd33113ed1bfd15d) | [Every transaction of the service account](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) |
| Created and published in one step. Oracle number 72, "JPY", comes from the page of the European Central Bank by the steps of [the walkthrough](#1-create-an-oracle-from-a-web-page) | [First publication](https://stellar.expert/explorer/testnet/tx/b8aa847533c50b1c6dac7fb21257597623bd15f3875c459972f4f8f17f63c3da) |
| A payment from the **Payments** page. Oracle number 73 holds the container rate. The contract refused a wrong category and a date outside the rate period, paid 623 test XLM for a valid order and refused to pay it twice | [Rate published](https://stellar.expert/explorer/testnet/tx/4d90cfadd7377e4e8f4b149e0fdd827e21a50c199fcc087738cf0d1ff8a999ca) · [Payment](https://stellar.expert/explorer/testnet/tx/b5f66003017304ff251418957fc14d61c0f20d24f02f66340a1d9caf28c57ec6) |
| A whole list in one oracle. **Select all** on three rates of a JSON address gave composite number 8, "rates per USD" | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/dbfc6386c08393d4f7bff1190388c718b2cb325232544897b48b8ae56949ad5e) |
| A public oracle with no account. The service registered oracle number 201 from the page of the European Central Bank and owns it. The browser held no key | [First publication](https://stellar.expert/explorer/testnet/tx/ffbdada62844575dcce41e9d58375ab8eafb8a3e3ad99f0afc0f806ed043745b) |
| [Android passkey test](docs/android-passkey/README.md). Chrome on an Android 16 emulator used the system credential picker. Its wallet owns EUR/USD oracle 209. | [Wallet deployment](https://stellar.expert/explorer/testnet/tx/615b7694296c17bed926ba3746188443427b4cdd8d71a1c84a263e923aa1d768) · [Wallet authorization](https://stellar.expert/explorer/testnet/tx/444b2b4fe753b28b75dcd825a5e08c69c18a2ca66f9a7a7d61f861db09ec8663) · [First publication](https://stellar.expert/explorer/testnet/tx/d3c1c0090597afcf164cfe2a4fd6ae6869875d785ace53cd456ef9d9f4d3340f) |
| An oracle owned by a passkey wallet. Signed in with a passkey of the virtual authenticator of Chrome, the [wallet](https://stellar.expert/explorer/testnet/contract/CBUYFN5DBX7JGM5FDK7Z3DMI3NYR3VMZLUAANPH3Q2JQHWZ7YSS4VZTE) registered oracle number 206 and the service paid the fee | [Registration, authorized by the wallet](https://stellar.expert/explorer/testnet/tx/43e8c584a35f58431e7999401441a0eca49b7bb7139694f28498ec1664435e9c) and [first publication, by the service](https://stellar.expert/explorer/testnet/tx/163cf397ba37bae3d169527f10a72b4529304c27d0cee110851ebb73a1ed5656) |

### A deposit pays for updates

We opened this deposit from the live demo on December 20, 2026, on "XLM payments". Its escrow is [CAXM…JQVK](https://stellar.expert/explorer/testnet/contract/CAXM4UHW7GYBJJNHRS4FV6A25FLRSOPTJPQLIKQZPUHLBLGAYI3RJQVK), created through the Trustless Work API.

| Claim | Evidence |
|---|---|
| The cost of 12 readings: 0.16 test USDC in four parts, at 0.1 XLM a reading and 0.1207 USD per XLM from Reflector. The service created the escrow. The payer is its only approver, and a second account of the payer signs returns | [Escrow created](https://stellar.expert/explorer/testnet/tx/739772a2607bf3d866b918377393d1814c7ae4129930e4f93cf61ab784d9b4f2) |
| The account of the browser bought its test USDC on the exchange of Testnet and sent it to the escrow | [Test USDC](https://stellar.expert/explorer/testnet/tx/40a88ab0116b582cde2dc85cb9178761933b743d60b18948bee08132a8cd8484) · [Deposit](https://stellar.expert/explorer/testnet/tx/ea68283d520984fab2ece94e41e409b99cb1e6ac8a16670465ab66e458335397) |
| With nobody on the page, the service published reading 516 and marked the first part as delivered, with where to check it | [Part delivered](https://stellar.expert/explorer/testnet/tx/781f30ccccc904bc41adac7c0c717b5cf872c933cb5e57c54e1e31effb37e281) |
| The payer approved it and the service collected 0.03988 test USDC: the part, less the 0.3% that Trustless Work keeps | [Approval](https://stellar.expert/explorer/testnet/tx/ab1c55a59d21844f82b7c8bfe7da66de2000d270b4e8fe9e37da14d8c133495a) · [Payment](https://stellar.expert/explorer/testnet/tx/0464536b1efbd6a44069a1c9541a21c87acb8b239c7617e08b3aa80332f02152) |
| The payer took back the three parts not delivered yet, each with two signatures of their own and none of the service | [First request](https://stellar.expert/explorer/testnet/tx/a9d2a1b837e40c4b45b0fc9f4e70c747656180a18d889b9dadd3a64cff9de024) · [First return](https://stellar.expert/explorer/testnet/tx/492232eb92610b24e57e96cd67ed454c5158a34eb819abab50c6155ac9d20176) |

### An example contract uses a reading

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

Wrong category (105) and out-of-period (110) were rejected during RPC simulation. The duplicate was also submitted to the ledger, and the balance of the recipient did not change. The same registry code also powers a weather oracle: [deploy your own](contracts/DEPLOY.md).

## Why Stellar

Soroban lets multiple consumers read one versioned observation and enforce their own acceptance rules. The rule is on-chain with the reading: its source says where the number is read, and its hash ties every reading to it. The freight contract looks up the rate of the service day, rechecks it, transfers the surcharge and stores a receipt in one transaction. A failed transfer rolls back the receipt.

### Stellar tools used

| Tool | What it does here | Where in the code |
|---|---|---|
| Soroban SDK | Registry, consumer, typed cross-contract calls and tests | [Rust workspace](contracts/) |
| JS SDK contract client and Friendbot | Register, publish and settle from the browser | [Testnet module](src/testnet.ts) |
| JS SDK contract client on the server | The publishing service signs `publish_batch` with its own key, one transaction at a time | [Service](server/service.ts) |
| OpenZeppelin stellar-access and stellar-contract-utils | Administrator authorization and emergency pause | [Registry](contracts/registry/src/lib.rs) |
| [Passkey Kit](https://github.com/kalepail/passkey-kit) smart wallets | Sign in with a passkey. The wallet owns the oracles of its user and signs its consent to each call. The server pays the fee and submits | [Browser](src/wallet.ts) · [Server](server/wallet.ts) |
| [Trustless Work](https://docs.trustlesswork.com) escrow | Holds the deposit that pays for the updates of an oracle. Its API builds each call, whoever it belongs to signs it, and the state is read from the escrow contract. The payer buys its test USDC on the exchange of Testnet | [Deposits](server/deposit.ts) · [Escrow](server/escrow.ts) · [Browser](src/pay.ts) |
| [Reflector](https://reflector.network) price oracle | Its contract gives the price of XLM in dollars, to quote a deposit. An old price is refused | [Price](server/reflector.ts) |
| Stellar Asset Contract | Transfers test XLM with payer authorization | [Freight Consumer](contracts/freight/src/lib.rs) |
| Stellar CLI and JS SDK | Build, deploy, publish and inspect transactions | [Demo](scripts/testnet.mjs) · [Verifier](scripts/verify-testnet.mjs) |

## How it differs

| Alternative | What it solves | What is missing for this case |
|---|---|---|
| [Reflector](https://github.com/reflector-network/reflector-contract) | Asset price oracles | The number in this case is a rate on the page of a carrier, not the price of an asset. The freight case also binds a web extraction rule, shipment type, service period and excerpt hash to an order. For the one asset price DataRelay needs, XLM in dollars, it reads Reflector. |
| A scraper and a publishing script of your own | Any number, for one team | Code to write, host and keep alive for each number, and a consumer cannot see what was read or from where. |

## How a page is read

- **By position, never by value.** A table cell by its row and column, a number in text by the words around it, a JSON field by its path. The recipe is public in the rule, so anyone can repeat the reading.
- **Pages drawn by scripts.** A browser on the server opens them, without passing as a person.
- **The reader names itself.** Every request says `DataRelay`, its version and where to learn about it. A site that refuses it stays unread.
- **Failures are named.** A reading that fails says whether the page changed, blocked the reader, did not answer or disagreed with a comparison source, and nothing is published in its place.

[How a page is read](docs/reading.md) has the details: tables and lists, decimal marks and scale, store prices, the optional agent, refresh intervals and change limits.

## Architecture

```mermaid
flowchart LR
    P[Any public page or JSON] --> RD["Guarded reader<br>numbers by position"]
    P -->|Drawn by scripts| BR["Headless Chromium<br>own container, behind a gate"]
    BR --> RD
    RD --> W["Workspace in the browser<br>React and Rust rules in WebAssembly"]
    AG[Optional agent] -.->|Writes the recipe| W
    W -->|Asks for an oracle| S["Publishing service<br>own key, wakes every 5 minutes"]
    PK[Passkey wallet] -.->|Signs as owner| S
    RD --> S
    S -->|Registers and publishes| R[Oracle Registry]
    R -->|Versioned reading| H["Freight Consumer<br>an example"]
    W -->|Test account pays the example order| H
    H -->|Authorized surcharge| T[Stellar Asset Contract]
    PY[Payer] -->|Deposits test USDC and approves each part| E["Trustless Work escrow<br>paid in parts"]
    S -->|Says when a part is delivered| E
    E -->|Pays the approved part| S
    RF[Reflector] -.->|Price of XLM| S
```

Not drawn: the presets with [reviewed parsers](server/extract.ts) and the [backup schedule](.github/workflows/update-oracles.yml) that wakes the service. [Where things are](docs/architecture.md) says which folder does what.

## Run it locally

Tested with Node.js 22.22.0, npm 10.9.4, Rust 1.95.0 and rustup. Run these commands from the project root.

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

Open the local URL printed by Vite. No environment variables are required. The optional ones are listed in [.env.example](.env.example). After editing Rust, restart the dev command to rebuild the embedded module.

`npm run dev` has no browser for pages drawn by scripts and no publishing service: those pages give no numbers, and an oracle is refreshed only while its page is open. [The service and the browser](#run-the-service-and-the-browser-too) start both on your machine.

Run the linter and tests, type-check, build and serve the single-file app with web readings enabled.

```bash
npm run lint
npm test
npm run build
npm run preview
```

For offline use, open `dist/index.html` directly in a modern browser. That copy has five built-in samples and the **Playground**, which simulates payments in USDC. Nothing in it reaches Testnet.

### Run the service and the browser too

These commands start everything the hosted demo has. Use one terminal for each `node` command.

```bash
npm run server:build
# Terminal 1: the browser that opens pages drawn by scripts, on port 8090.
BROWSER_CHANNEL=chrome node build/browser.cjs
# Terminal 2: the page, its API and the publishing service, on http://localhost:8080.
DATARELAY_BROWSER=http://127.0.0.1:8090 node build/server.cjs
```

- `BROWSER_CHANNEL=chrome` uses the Google Chrome of the machine. Without Chrome, run `npx playwright-core install chromium` once and leave the variable out.
- In PowerShell, set a variable on its own line first: `$env:BROWSER_CHANNEL = 'chrome'`. If a port is taken, set `PORT` for that command.
- On its first start the server creates a Testnet account, funded by Friendbot, keeps its key in `data/` and registers the seven preset oracles on the shared registry. Keep `data/` to start again with the same account.
- With the service running, **Create and publish** needs no key in the browser and **Sign in** appears.
- **Pay for its updates** appears when the server has a [key at Trustless Work](docs/hosting.md#deposits-that-pay-for-updates) in `TRUSTLESS_WORK_KEY`.

### Build and verify the contracts

Use Stellar CLI 28.0.0 for the WASM build. The browser module and the Soroban contracts use separate targets.

```bash
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
npm run testnet:verify
```

### Put it online

`npm run server:build` writes a standalone server for any machine with Node 22.19 or newer, and [deploy/compose.yml](deploy/compose.yml) adds the browser in a second container. The live demo is a static page that forwards its API to such a server. [Hosting DataRelay](docs/hosting.md) has the steps and the variables.

### Deploy your own contracts

`npm run oracle:plan`, `oracle:setup`, `oracle:deploy` and `oracle:publish` install the freight project, or one of your own, from a [template](contracts/templates/bridge.json). The [deployment guide](contracts/DEPLOY.md) explains each step.

`npm run oracle:verify` needs no key. It checks the contracts and rules on Testnet against the [published record](contracts/deployments/bridge.json). A build depends on its folder, so on another machine it reports that its build differs and verifies the published one.

## Measured results

| What | Result | How it was measured |
|---|---|---|
| Creating and publishing one oracle from the browser | 11 s for a freight rate and 19 s for a web page, from the click to **Published on Stellar Testnet** | Two runs on the hosted demo on December 18, 2026 |
| Fee to publish | 0.092 to 0.100 test XLM for one reading and 0.275 to 0.300 for a composite of three. It follows the rate of the network: the same update went from 0.094 to 0.100 in a day | `fee_charged` of the publications of the service, from Horizon on December 18, 2026 |
| An unchanged value checked every 5 minutes for a day | 288 checks and 24 publications: one confirmation an hour | [Scheduler test with a simulated clock](tests/schedule.test.ts) |
| A 5-minute oracle left alone, when every check was still published | On December 18, 2026 it paused for six hours: the guard reported the page as changed in 69 of 132 rounds | The log of the service, from 04:00 to 15:00 UTC |
| Opening a deposit | 20 s from its first transaction to the money in the escrow. Creating the escrow cost the service 0.174 test XLM | Ledger times and `fee_charged` of [the deposit above](#a-deposit-pays-for-updates), from Horizon on December 20, 2026 |
| Rust tests | 17 contract tests and 3 rule tests passed | `npm run contracts:test` on December 17, 2026 |
| TypeScript tests | 141 passed, from locale handling and suggestions to alternative sources, passkey wallets, deposits and repeat payments | `npm test` on December 20, 2026 |

[Measured results](docs/measurements.md) has the rest.

## What is real and what is not

| Real | Simulated, missing or not verified |
|---|---|
| Numbers of any public page or JSON address, found by position and checked against their evidence | No pages behind a login or that refuse automated readers. One oracle holds up to eight values. Suggestions can miss a number, which is then in the full list |
| Pages drawn by scripts, read through headless Chromium on our server | Not inside frames or shadow DOM. Nobody is told when a page changes: its owner sees it on the dashboard |
| Oracles registered and published on Testnet by the service, and orders settled there in test XLM | A public oracle cannot be changed or handed over. The service accepts 12 new oracles an hour from one connection. The copy that opens from disk simulates payments in USDC. No real money anywhere |
| Signing in with a passkey: a smart wallet on Testnet owns the oracles of its user | We ran the same end-to-end passkey tests on both a physical device and an Android 16 emulator. In both runs, we created a passkey, deployed a wallet, signed in and authorized oracle registration. We then verified that the wallet owned the oracle and that Stellar Testnet recorded the first reading. [Test procedure and evidence](docs/android-passkey/README.md). An owner cannot yet pause or change an oracle from the page |
| Deposits that pay for updates, held in a Trustless Work escrow and priced with Reflector | Test USDC from the disposable account of the browser: a passkey wallet cannot pay. The payer approves each part by hand. Nothing is paused for lack of payment |
| APIs that ask for a key, which stays on the server and never enters the rule | Tested with test keys and one public demo key. The hosted demo has none |
| An optional agent that writes the recipe, and an experimental browser lab | Neither runs on the hosted demo. The agent only chooses among numbers already found. The readings of the lab are never published |
| The service keeps updated every oracle that names it as publisher | Updates depend on the source. From December 18 to 20, 2026 the fuel prices of the hosted demo went unread for about 30 hours: their site refused a reader that gave no version. On December 18 an oracle read through the browser paused for six hours |

[What is real and what is not](docs/limits.md) has every limit in full.

**Trust model.** A designated publisher reports the value and the time it observed. A hash binds the text it kept to the reading, but cannot prove that the website served that text. The contracts check authorization, bounds and freshness against ledger time, and a reading expires at the age its rule sets, unless a new publication replaces it. A deposit trusts the service to say when the readings of a part exist, which anyone can check on the registry, and never with the money.

## Design decisions

- **The recipe is the rule.** A rule holds the address and where the number is, never the value, so anyone can repeat a reading.
- **A failed reading publishes nothing.** The guard says whether a page changed, blocked access, failed to answer or disagreed with a comparison source, and the last reading expires on its own.
- **One oracle per number, grouped when they belong together.** Each keeps its own limits and history, and a silent member leaves a gap instead of a stale value.
- **The reader never disguises itself.** A site that refuses automated readers stays unread.
- **Updates are paid per reading published, from an escrow the payer controls.** The service is paid only for what the registry shows, and it never holds money that is not yet its own.

[Design decisions](docs/decisions.md) has all of them, newest first, each with its reason and what we discarded.

## Prior work and credits

The [product brief](PRODUCT.md) explains the demo and its limits. The [design system](DESIGN.md) covers the [brand assets](BRAND.md), type, interactions and responsive layout. The globe renders [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land geometry bundled with [world-atlas](https://github.com/topojson/world-atlas) and decoded with [topojson-client](https://github.com/topojson/topojson-client).

[Passkey Kit](https://github.com/kalepail/passkey-kit) (MIT) creates the passkey wallets and signs with them in the browser. [Playwright](https://github.com/microsoft/playwright) (Apache-2.0) drives headless Chromium, from its published container image and with its seccomp profile. The registry and freight logic are original to DataRelay. They use [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT) and the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0). Deposits call the API and the deployed escrows of [Trustless Work](https://docs.trustlesswork.com) and read the deployed oracle of [Reflector](https://github.com/reflector-network/reflector-contract) (MIT), with no code of either copied here. Reflector and [Stellar examples](https://github.com/stellar/soroban-examples) also informed the design. The registry exposes a custom data interface. A SEP-40 adapter is a possible future addition.

## License

[MIT](LICENSE)
