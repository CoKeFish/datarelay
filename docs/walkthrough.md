# DataRelay walkthrough and Testnet evidence

[Project overview](../README.md) · [Live demo](https://datarelay-stellar.vercel.app) · [Measurements](measurements.md)

## Try it in 2 minutes

The interface comes in English, Spanish and Brazilian Portuguese: choose **EN / ES / PT** in the header. These steps use the English labels. Source excerpts, custom names and contract IDs stay as entered.

### 1. Create an oracle from a web page

1. Open the [app](https://datarelay-stellar.vercel.app) and choose **Try an example**. It opens the euro reference rates of the European Central Bank. Select one currency. Each one can be its own oracle, and up to eight fit in one.
2. Choose **Review data**. Compare the value in **Source evidence** with the page of the bank, and change the name or the unit if they are wrong. Review the update interval and the largest change you want to allow.
3. Under **Who owns it?**, keep **Public** or choose **Mine, with a passkey**. A passkey creates a wallet on Testnet that owns the oracle, so you always get a new one. **Public** needs no sign-in and shares one oracle among everyone who asks for the same data.
4. Select **Create and publish** and keep the tab open through **Prepare**, **Register** and **First reading**. **Published on Stellar Testnet** shows the ID and **View transaction**. When the public oracle already existed, your reading joins it and the page says which number it got. Asked again within a minute, it shows that same publication. If the registry refuses the new reading, **Existing oracle found** shows the web reading and the last confirmed Testnet value separately. **View oracle** opens the detail in every case. **Pay for its updates** is optional: the service keeps the oracle updated without it.

### 2. Watch an example contract use a reading

Any contract can read an oracle. This example pays the fuel surcharge of a freight order and refuses the orders it should not pay.

1. Select **See a contract pay with an oracle** from the publication result, or open **Payments**. Choose **Use the public container rate**: it brings the surcharge that the carrier Old Dominion publishes for containers, with the reading already on Testnet when it still says the same. Check the ID under **Rate oracle**. The order starts at 1,000 test XLM and the first day of the selected rate. The December 16, 2026 rate of 62.30% gave 623 test XLM. A later week can differ.
2. Select **Verify source**. Old Dominion does not let other sites read its page from a browser, so open **Old Dominion** and copy the whole paragraph from **CONTAINER SHIPMENTS** through **ODFL 705 TARIFF ONLY**. Select **Compare pasted text**. The comparison reports the Testnet sequence, rate and dates. Review any difference before paying.
3. Choose **Wrong category** and select **Pay on Testnet with test XLM**. The contract refuses a mismatched shipment in a simulation, so there is no transaction and nothing is paid. The page links to [a refusal that did reach the network](https://stellar.expert/explorer/testnet/tx/1e7db05f5eb13fd167e636798abe2a688068c7ef8fa29c425c97d04b865cd449). **Expired rate** selects a day outside the displayed period.
4. Choose **Valid order** and pay. Check the order ID, oracle ID and transaction link. **Test duplicate payment** retries the same order. A stored receipt prevents a second transfer.

### Check a source independently

The browser can read Coinbase XLM/USD and the New York temperature directly. Old Dominion does not allow it, so the container and LTL rates are compared with the text you paste. The browser sends no cookies. It requests the rule and reading from Stellar RPC. The check rejects changed rules, missing readings and mismatched categories or dates. A matching number is a point-in-time comparison. It cannot prove the original website response or prevent a later change. A pasted comparison stays in the browser and only checks the supplied text. Neither check signs transactions or changes the contract's trust model.

For a currency example, paste the [European Central Bank rate table](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) into **Create oracle**, select **Suggest data** and choose **JPY**. Verify the heading and row before publishing.

Paying needs a key, so the page keeps a test account in the local storage of this browser. It controls only worthless Testnet funds. Never send real funds to it.

**Without a network.** The built page also opens from disk, with five sample oracles and a **Playground** that simulates payments in USDC with the same Rust rules. Nothing in it reaches Testnet.

### 3. More to try

- **Come back to your wallet.** **Sign in** in the header opens the passkey wallet you created before. While signed in, **Mine, with a passkey** is already selected.
- **An API with names and units.** Paste `https://mindicador.cl/api`. Each indicator of Chile comes with the name and the unit that the API gives it, such as "Unidad de fomento (UF)" in CLP.
- **Pay for an oracle's updates.** In **Explore**, select an oracle that DataRelay keeps updated and, under **Pay for its updates**, select **Deposit**. The Testnet account of your browser gets its test USDC by itself. For a deposit of 12 publications, the first part shows **Delivered** after three new ones: **Approve** pays it, and **Take back what is left** returns the rest.
- **Every oracle, without creating one.** **Explore** lists the registry: each piece of data once, with its value, owner and the line a contract uses to read it.
- **A page drawn by scripts.** Paste `https://stellar.expert/explorer/public/asset`. A download finds no numbers, so DataRelay opens the page in a browser on its server.
- **A whole list in one oracle.** Paste `https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,JPY` and choose **Select all**: one transaction registers the three rates.
- **A page that cannot be read.** Paste `weather.com` and choose a city: DataRelay offers the temperature from [Open-Meteo](https://open-meteo.com/) instead and can check it against a second source on every read. [Source selection and checks](reading.md#alternative-sources).
- **A popular page.** Paste `google.com/finance/quote/USD-COP`, `coingecko.com/en/coins/stellar` or `github.com/stellar/stellar-core`: the page offers numbers from public APIs and names the provider of each. [Supported pages](reading.md#popular-pages).

## Proof on testnet

### Oracles made from web pages

These examples record runs of the live demo from December 17 to 20, 2026. The DataRelay service signed every publication with its own key.

| Claim | Evidence |
|---|---|
| A page drawn by scripts. A download of the [asset list of StellarExpert](https://stellar.expert/explorer/public/asset) gave no numbers. The browser gave 61, and four data addresses. **USDC circle.com · Payments** in **Explore** (oracle 226) is read from the page as drawn, every five minutes | [First publication](https://stellar.expert/explorer/testnet/tx/90a5e7e71fcd2dc52179dc4251bbb6488b648fdc3a685647e4227405cf7359bc) |
| A page that drops the number. Oracle 34, "XLM payments", read the XLM row of that same list from December 17. On December 20, 2026 the row was missing from the list for about an hour. The service reported the page as changed and published nothing, so the oracle expired instead of keeping an old number alive. When the row came back, it went on by itself | [Number 657, 14:38 UTC](https://stellar.expert/explorer/testnet/tx/85e0a769f9174085f1367c3f3ccfb7792adfc6bebd3720aac78390ba032053a0) · [Number 658, 15:47 UTC](https://stellar.expert/explorer/testnet/tx/8c8d827e9822aa6dcc1cc6af810e8d0ed073441dc124f8430c7ce5d709805afc) |
| A whole table from its data address. The composite "Stellar assets" holds the prices of XLM, USDC and AQUA | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/0d93c06069e5ae593de5ca8d150d7f19d1e8f3c5559bbc157248ecf1a0478fa9) |
| Several addresses under one ID. The composite "Game prices" reads three Steam addresses, and `get_group_latest` returned the three prices in one call | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/12eb1fc5cd9e4c057aad20dd61f1093d24e8caef97091d9357dc077451df0386) |
| Updates with nobody on the page. We asked for "XLM payments" once. On December 18, 2026 at 01:10 UTC the service signed [its reading number 21](https://stellar.expert/explorer/testnet/tx/0415ab87937f0f413b5aafcbaa6003e94cab0ecdaff03277fd33113ed1bfd15d) | [Every transaction of the service account](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) |
| Created and published in one step. Oracle number 72, "JPY", comes from the page of the European Central Bank by the steps of [the currency example](#check-a-source-independently) | [First publication](https://stellar.expert/explorer/testnet/tx/b8aa847533c50b1c6dac7fb21257597623bd15f3875c459972f4f8f17f63c3da) |
| A payment from the **Payments** page. Oracle number 208 holds the container rate. The contract refused a wrong category and a date outside the rate period, paid 623 test XLM for a valid order and refused to pay it twice | [Rate published](https://stellar.expert/explorer/testnet/tx/0f4790953de6058fa9a0cce0166097ff8d08a4466341d61b8fe2c7d3a20099b2) · [Payment](https://stellar.expert/explorer/testnet/tx/8d46c0a0d86e4a51e82ac777ca7d5eef417a1ec71601d3d3ac92e8297282a96d) · [Refused retry](https://stellar.expert/explorer/testnet/tx/1e7db05f5eb13fd167e636798abe2a688068c7ef8fa29c425c97d04b865cd449) · [Record](../contracts/deployments/payment.json) |
| A whole list in one oracle. **Select all** on three rates of a JSON address gave composite number 8, "rates per USD" | [Three readings in one transaction](https://stellar.expert/explorer/testnet/tx/dbfc6386c08393d4f7bff1190388c718b2cb325232544897b48b8ae56949ad5e) |
| A public oracle with no account. The service registered oracle number 201 from the page of the European Central Bank and owns it. The browser held no key | [First publication](https://stellar.expert/explorer/testnet/tx/ffbdada62844575dcce41e9d58375ab8eafb8a3e3ad99f0afc0f806ed043745b) |
| [Samsung Galaxy S25 Ultra passkey test](android-passkey/README.md#samsung-galaxy-s25-ultra). On Android 17, the wallet authorized oracle 210 and reopened with the same passkey after sign-out. | [Wallet deployment](https://stellar.expert/explorer/testnet/tx/c60f66f3ce21e39f8efb096ca7976522bcd5834ae7989f73428a476d70c728a3) · [Wallet authorization](https://stellar.expert/explorer/testnet/tx/715d77711e2c24210436ebef0560b8634b4a138c951aafef1d101a7471896108) · [First publication](https://stellar.expert/explorer/testnet/tx/7f0b88fa348c364823e663b1708da5cc0c703664e17e4eb6f37f1f581e365d61) |
| [Android passkey test](android-passkey/README.md). Chrome on an Android 16 emulator used the system credential picker. Its wallet owns EUR/USD oracle 209. | [Wallet deployment](https://stellar.expert/explorer/testnet/tx/615b7694296c17bed926ba3746188443427b4cdd8d71a1c84a263e923aa1d768) · [Wallet authorization](https://stellar.expert/explorer/testnet/tx/444b2b4fe753b28b75dcd825a5e08c69c18a2ca66f9a7a7d61f861db09ec8663) · [First publication](https://stellar.expert/explorer/testnet/tx/d3c1c0090597afcf164cfe2a4fd6ae6869875d785ace53cd456ef9d9f4d3340f) |
| An oracle owned by a passkey wallet. Signed in with a passkey of the virtual authenticator of Chrome, the [wallet](https://stellar.expert/explorer/testnet/contract/CBUYFN5DBX7JGM5FDK7Z3DMI3NYR3VMZLUAANPH3Q2JQHWZ7YSS4VZTE) registered oracle number 206 and the service paid the fee | [Registration, authorized by the wallet](https://stellar.expert/explorer/testnet/tx/43e8c584a35f58431e7999401441a0eca49b7bb7139694f28498ec1664435e9c) and [first publication, by the service](https://stellar.expert/explorer/testnet/tx/163cf397ba37bae3d169527f10a72b4529304c27d0cee110851ebb73a1ed5656) |

### A deposit pays for updates

We opened this deposit from the live demo on December 20, 2026, on "XLM payments". Its escrow is [CAXM…JQVK](https://stellar.expert/explorer/testnet/contract/CAXM4UHW7GYBJJNHRS4FV6A25FLRSOPTJPQLIKQZPUHLBLGAYI3RJQVK), created through the Trustless Work API.

| Claim | Evidence |
|---|---|
| The original quote for 12 readings was 0.16 test USDC in four parts, at the historical estimate of 0.1 XLM a reading and 0.1207 USD per XLM from Reflector. The service created the escrow. The payer is its only approver, and a second account of the payer signs returns | [Escrow created](https://stellar.expert/explorer/testnet/tx/739772a2607bf3d866b918377393d1814c7ae4129930e4f93cf61ab784d9b4f2) |
| The account of the browser bought its test USDC on the exchange of Testnet and sent it to the escrow | [Test USDC](https://stellar.expert/explorer/testnet/tx/40a88ab0116b582cde2dc85cb9178761933b743d60b18948bee08132a8cd8484) · [Deposit](https://stellar.expert/explorer/testnet/tx/ea68283d520984fab2ece94e41e409b99cb1e6ac8a16670465ab66e458335397) |
| With nobody on the page, the service published reading 516 and marked the first part as delivered, with where to check it | [Part delivered](https://stellar.expert/explorer/testnet/tx/781f30ccccc904bc41adac7c0c717b5cf872c933cb5e57c54e1e31effb37e281) |
| The payer approved it and the service collected 0.03988 test USDC: the part, less the 0.3% that Trustless Work keeps | [Approval](https://stellar.expert/explorer/testnet/tx/ab1c55a59d21844f82b7c8bfe7da66de2000d270b4e8fe9e37da14d8c133495a) · [Payment](https://stellar.expert/explorer/testnet/tx/0464536b1efbd6a44069a1c9541a21c87acb8b239c7617e08b3aa80332f02152) |
| The payer took back the three parts not delivered yet, each with two signatures of their own and none of the service | [First request](https://stellar.expert/explorer/testnet/tx/a9d2a1b837e40c4b45b0fc9f4e70c747656180a18d889b9dadd3a64cff9de024) · [First return](https://stellar.expert/explorer/testnet/tx/492232eb92610b24e57e96cd67ed454c5158a34eb819abab50c6155ac9d20176) |

### An example contract uses a reading

The [recorded run](../contracts/deployments/settlement.json) used fresh Friendbot-funded accounts on December 17, 2026. The publisher and payer were distinct from the registry owner. The owner received the demonstration payment. All balances in the JSON file are in stroops (10,000,000 per XLM).

| Claim | Evidence |
|---|---|
| Deploy Oracle Registry | [CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY](https://stellar.expert/explorer/testnet/tx/346d1eb1efd536d71b9c5c5001b3f06ac4b433504fc6122a5c68bbc6ccb173d1) |
| Deploy Freight Consumer with the registry and native XLM token | [CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4](https://stellar.expert/explorer/testnet/tx/06e3962c47fd0ffd32ff35779a699892c8573e48f14189758a4b1e81b3d9a34d) |
| Install three named rules in one transaction | [Installation](https://stellar.expert/explorer/testnet/tx/e86ad5eaf8245d4f8b4a408b9c2aa672125033ab60913a44b5f8bb4762719ebb) |
| Deploy the same registry for temperature alone | [CD3IDUKD6QTFHYQNZELXJLLVM3DJTASMICC3CKS6CMFUDSL4AGGQA4F4](https://stellar.expert/explorer/testnet/contract/CD3IDUKD6QTFHYQNZELXJLLVM3DJTASMICC3CKS6CMFUDSL4AGGQA4F4) · [Publication](https://stellar.expert/explorer/testnet/tx/03d84160d51caddd0aea4f3a92b7467fed91aa7707d295742c6c5bba45d25295) |
| Publish container 62.30%, LTL 40.82% and US diesel 5.015 USD/gal | [Batch in ledger 6303766](https://stellar.expert/explorer/testnet/tx/5b8dd61085db41d813d7b2a861db56e35fa14a643c5d273ea99cf970dbbd7900) |
| Transfer the 623 XLM surcharge on a 1,000 XLM base | [Settlement in ledger 6303775](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) |
| Reject the same order under a new transaction sequence, error 101 | [Failed retry in ledger 6303776](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b) |

Wrong category (105) and out-of-period (110) were rejected during RPC simulation. The duplicate was also submitted to the ledger, and the balance of the recipient did not change. The same registry code also powers a weather oracle: [deploy your own](../contracts/DEPLOY.md).

## Why Stellar

Soroban lets multiple consumers read one versioned observation and enforce their own acceptance rules. The rule is on-chain with the reading: its source says where the number is read, and its hash ties every reading to it. The freight contract looks up the rate of the service day, rechecks it, transfers the surcharge and stores a receipt in one transaction. A failed transfer rolls back the receipt.

### Stellar tools used

| Tool | What it does here | Where in the code |
|---|---|---|
| Soroban SDK | Registry, consumer, typed cross-contract calls and tests | [Rust workspace](../contracts/) |
| JS SDK contract client and Friendbot | Register, publish and settle from the browser | [Testnet module](../src/testnet.ts) |
| JS SDK contract client on the server | The publishing service signs `publish_batch` with its own key, one transaction at a time | [Service](../server/service.ts) |
| OpenZeppelin stellar-access and stellar-contract-utils | Administrator authorization and emergency pause | [Registry](../contracts/registry/src/lib.rs) |
| [Passkey Kit](https://github.com/kalepail/passkey-kit) smart wallets | Sign in with a passkey. The wallet owns the oracles of its user and signs its consent to each call. The server pays the fee and submits | [Browser](../src/wallet.ts) · [Server](../server/wallet.ts) |
| [Trustless Work](https://docs.trustlesswork.com) escrow | Holds the deposit that pays for the updates of an oracle. Its API builds each call, whoever it belongs to signs it, and the state is read from the escrow contract. The payer buys its test USDC on the exchange of Testnet | [Deposits](../server/deposit.ts) · [Escrow](../server/escrow.ts) · [Browser](../src/pay.ts) |
| [Reflector](https://reflector.network) price oracle | Its contract gives the price of XLM in dollars, to quote a deposit. An old price is refused | [Price](../server/reflector.ts) |
| Stellar Asset Contract | Transfers test XLM with payer authorization | [Freight Consumer](../contracts/freight/src/lib.rs) |
| Stellar CLI and JS SDK | Build, deploy, publish and inspect transactions | [Demo](../scripts/testnet.mjs) · [Verifier](../scripts/verify-testnet.mjs) |

## How it differs

| Alternative | What it solves | What is missing for this case |
|---|---|---|
| [Reflector](https://github.com/reflector-network/reflector-contract) | Asset price oracles | The number in this case is a rate on the page of a carrier, not the price of an asset. The freight case also binds a web extraction rule, shipment type, service period and excerpt hash to an order. For the one asset price DataRelay needs, XLM in dollars, it reads Reflector. |
| A scraper and a publishing script of your own | Any number, for one team | Code to write, host and keep alive for each number, and a consumer cannot see what was read or from where. |

## Run it locally

Tested with Node.js 22.22.0, npm 10.9.4, Rust 1.95.0 and rustup. Run these commands from the project root.

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

Open the local URL printed by Vite. No environment variables are required. The optional ones are listed in [.env.example](../.env.example). After editing Rust, restart the dev command to rebuild the embedded module.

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

These commands start the page, its API, the publishing service and the browser, with no keys to set up. Two things of the hosted demo need keys of your own. [The AI agent](hosting.md#the-agent) is one: without it, fixed rules suggest and name the numbers, and the same page always gives the same suggestions. [Deposits](hosting.md#deposits-that-pay-for-updates) are the other. Use one terminal for each `node` command.

```bash
npm run server:build
# Terminal 1: the browser that opens pages drawn by scripts, on port 8090.
BROWSER_CHANNEL=chrome node build/browser.cjs
# Terminal 2: the page, its API and the publishing service, on http://localhost:8080.
DATARELAY_BROWSER=http://127.0.0.1:8090 node build/server.cjs
```

- `BROWSER_CHANNEL=chrome` uses the Google Chrome of the machine. Without Chrome, run `npx playwright-core install chromium` once and leave the variable out. In PowerShell, set a variable on its own line first: `$env:BROWSER_CHANNEL = 'chrome'`.
- On its first start the server creates a Testnet account, funded by Friendbot, keeps its key in `data/` and registers the seven preset oracles on the shared registry.
- With the service running, **Create and publish** needs no key in the browser and **Sign in** appears. **Pay for its updates** appears when the server has a [key at Trustless Work](hosting.md#deposits-that-pay-for-updates).
