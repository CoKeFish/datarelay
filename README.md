# DataRelay

**DataRelay lets teams building on Stellar turn any number published on a web page into an oracle their smart contract can read, without writing code.**

[Open DataRelay](https://datarelay-stellar.vercel.app) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Verify on Testnet](#proof-on-testnet) · [Run locally](#run-it-locally)

[![DataRelay home screen with Create oracle, Try an example and sample feeds](docs/datarelay.png)](https://datarelay-stellar.vercel.app)

On December 17, 2026, [Old Dominion](https://www.odfl.com/us/en/resources/fuel-surcharge.html) showed two fuel surcharges on the same page. The [saved readings](contracts/deployments/settlement.json) show 62.30% for ODFL 705 containers for December 16–22 and 40.82% for less-than-truckload shipments for December 23–29. On a 1,000 XLM base, choosing the wrong row would change the surcharge by **214.80 XLM**.

DataRelay lets you choose a row, check the source excerpt and publish a rule that a Soroban contract can read. The [freight example](contracts/freight/src/lib.rs) uses that rule to decide whether an order qualifies for payment. You can use the same workflow for exchange rates, product prices or other public data.

Built for [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon) on Stellar Testnet.

## Try it in 2 minutes

1. Open the [live demo](https://datarelay-stellar.vercel.app) and choose **Try an example**. DataRelay opens the European Central Bank’s exchange rate table. The interface supports English, Spanish and Brazilian Portuguese.
2. Select **JPY** and then **Review data**. Check the row and column heading against **Source evidence**. Choose the frequency and change limit. If the limit rounds down to zero, only identical values pass. Choose **No limit** only if you accept any change.
3. Choose **Create and publish** and keep the tab open. For a new oracle, select **View transaction**. If you see **Existing oracle found**, compare the web reading with the last confirmed value and select **View registry on Stellar**. Reuse needs no new transaction. Save the oracle ID for your contract.
4. Open **Explore** to see the latest reading, owner and source. To own a new oracle yourself, choose **Sign in**, create a passkey and select **Make it mine** during review. Without a passkey the service owns the public oracle.

### Try a payment

In **Payments**, select **Use the public container rate**. Choose **Wrong category**, then **Pay on Testnet with test XLM**. The contract should refuse the order. Try **Valid order** and repeat the payment. The second attempt should fail because the contract has already stored the receipt.

The browser keeps a disposable Testnet account for this example. Never send real funds to it. The [full walkthrough](docs/walkthrough.md) also covers composite oracles, pages rendered by scripts and deposits.

## Proof on Testnet

| What to check | Evidence |
|---|---|
| A contract paid 623 test XLM on a 1,000 XLM order and rejected a duplicate | [Payment](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) · [Rejected retry](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b) |
| A Samsung Galaxy S25 Ultra authorized oracle 210 and reopened the same wallet after sign-out | [Authorization](https://stellar.expert/explorer/testnet/tx/715d77711e2c24210436ebef0560b8634b4a138c951aafef1d101a7471896108) · [Phone and emulator evidence](docs/android-passkey/README.md) |
| [A contract of about 60 lines](contracts/reader/src/lib.rs) read oracle 72, the yen per euro of the European Central Bank, and refused a rule it did not trust | [Reading: 172.87](https://stellar.expert/explorer/testnet/tx/82c744882a151a67d58333129640c9900f5f11e71e8cf576ff18043133481575) · [Contract](https://stellar.expert/explorer/testnet/contract/CCKP4AIZJZJOHD3ZIKCTDY3S7IXSYJJYYJCE6AP2NBTOP3RSXHRE6JCK) |
| The payer approved one part of a deposit and recovered the rest | [Escrow](https://stellar.expert/explorer/testnet/contract/CAXM4UHW7GYBJJNHRS4FV6A25FLRSOPTJPQLIKQZPUHLBLGAYI3RJQVK) · [Transaction history](docs/walkthrough.md#a-deposit-pays-for-updates) |

**Stellar Testnet** · [Oracle Registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) · [Example consumer contract](https://stellar.expert/explorer/testnet/contract/CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4)

The [deployment record](contracts/deployments/bridge.json) lists the contract IDs, WASM hashes and rules. The [evidence tables](docs/walkthrough.md#proof-on-testnet) link to individual transactions. These are historical results. Live values and network fees change.

## Evidence of the problem

[DT1 Logistics](https://github.com/DT1logistics/dt1-tms/pull/29) tests that a Sunday shipment keeps its week's fuel rate once Monday's rate appears. On Stellar, [Refract](https://github.com/Refract-Protocol/refract-backend/issues/35) could show readings to users while its claims contract lacked the data. The team [added a scheduled publisher](https://github.com/Refract-Protocol/refract-backend/pull/138).

[Review the evidence from 10 public repositories and reproduce DataRelay's service date test](docs/problem-evidence.md).

## How it works

The reader records where to find each number in a table, text passage or JSON response. It checks the source on schedule, publishes changes and periodically confirms unchanged values before they expire. If the page stops answering or a reading fails its checks, the service withholds the update. [Reading rules](docs/reading.md) explain how it handles changes to the page.

The registry stores a versioned rule and its observations on Stellar. A consumer calls `get_latest` for one value or `get_group_latest` for up to eight. The freight contract checks the shipment type, service date and freshness, then transfers the surcharge and records a receipt in one transaction. A failed transfer rolls back the receipt.

### What updates cost

Review shows the estimated cost of 30 days if every check publishes. The server averages the cost per reading across its last 20 confirmed batches within 24 hours. Without recent data it uses a [configurable estimate](docs/hosting.md#deposits-that-pay-for-updates) of 0.112 test XLM per reading.

An optional deposit in test USDC helps pay for publications. Reflector supplies the XLM price. Trustless Work holds the funds in escrow, split into up to four parts rounded up to whole cents. The payer approves each delivery and can reclaim undelivered parts. Existing deposits keep their agreed amounts.

## Why Stellar

Soroban lets any number of contracts read one versioned reading and apply their own rules to it. The rule, its hash and the reading are stored together on-chain, so a consumer can refuse a reading that is too old or that comes from a rule it did not agree to. The freight example looks up the rate of the service day, checks it, transfers the surcharge and stores a receipt in one transaction, and a failed transfer rolls the receipt back.

| Stellar tool | What it does here | Code |
|---|---|---|
| Soroban SDK and OpenZeppelin Stellar Contracts | The Oracle Registry with its administrator and emergency pause, and the contracts that read it | [Registry](contracts/registry/src/lib.rs) · [Freight](contracts/freight/src/lib.rs) · [Reader](contracts/reader/src/lib.rs) |
| JS SDK, Stellar RPC and Friendbot | The service signs registrations and `publish_batch`. The browser pays orders with a disposable test account | [Service](server/service.ts) · [Browser](src/testnet.ts) |
| [Passkey Kit](https://github.com/kalepail/passkey-kit) smart wallets | A passkey wallet owns the oracles of its user and signs its consent. The service pays the fee | [Browser](src/wallet.ts) · [Server](server/wallet.ts) |
| [Trustless Work](https://docs.trustlesswork.com) escrow | Holds the deposit that pays for updates and releases it part by part | [Deposits](server/deposit.ts) |
| [Reflector](https://reflector.network) price oracle | The price of XLM in dollars, to quote a deposit | [Price](server/reflector.ts) |
| Stellar Asset Contract | Moves test XLM and test USDC | [Freight](contracts/freight/src/lib.rs) |

## Read an oracle from your contract

[contracts/reader](contracts/reader/src/lib.rs) is a complete contract of about 60 lines. It reads the current value of a feed and refuses it when no reading is in force, or when the feed follows another rule than the one the contract trusts:

```rust
let registry = RegistryClient::new(&e, &registry);
let rule = registry.get_feed(&feed).rule;
if rule.rule_hash != rule_hash {
    panic_with_error!(&e, Error::OtherRule)
}
let Some(reading) = registry.get_latest(&feed) else {
    panic_with_error!(&e, Error::NoReading)
};
```

On Testnet the [deployed reader](https://stellar.expert/explorer/testnet/contract/CCKP4AIZJZJOHD3ZIKCTDY3S7IXSYJJYYJCE6AP2NBTOP3RSXHRE6JCK) read oracle 72 and returned [172870000 with 6 decimals](https://stellar.expert/explorer/testnet/tx/82c744882a151a67d58333129640c9900f5f11e71e8cf576ff18043133481575), that is 172.87 yen per euro. Asked with another rule hash, it refused. Its tests run it against the registry: `cargo test --manifest-path contracts/Cargo.toml -p datarelay-reader`. To use it, copy it with the [client of the registry](contracts/interface/src/lib.rs), keep the two checks and put your own logic where the value is used.

## What is real and what is not

The hosted service publishes on Stellar Testnet. The publisher reports the value and observation time. A hash connects a reading to the text the service retained. It cannot prove what the website served. The contracts enforce authorization, bounds and expiry.

The demo uses test assets only. It requires public sources, supports up to eight values per group and has no hosted AI agent. The browser’s test account pays deposits. Passkey wallets can own oracles. See [known limits](docs/limits.md), [measurements](docs/measurements.md) and [design decisions](docs/decisions.md).

## Run it locally

Use Node.js 22.22, npm 10 and Rust 1.95.0 with rustup. From the repository root, run

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

Open the URL printed by Vite. For scheduled updates and pages that require a browser, [start the standalone services](docs/walkthrough.md#run-the-service-and-the-browser-too). The [architecture](docs/architecture.md) and [hosting guide](docs/hosting.md) explain the deployment options.

Run `npm run lint`, `npm test` and `npm run build` to check the app. Opening `dist/index.html` from disk uses sample data and simulates payments offline.

### Build and verify the contracts

With Stellar CLI 28.0.0 installed, run

```bash
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
npm run oracle:verify -- --published
```

Verification reads Testnet without a signing key. A native build on Windows matches byte for byte or passes the function comparison, depending on the folder it runs in. The repeatable Linux build differs by nine bytes and fails that comparison. Run `npm run contracts:verify` to check both deployed hashes independently. See the [verification guide](contracts/DEPLOY.md#reproducible-build) for the Docker build and exact scope of each check.

## Prior work and credits

[Passkey Kit](https://github.com/kalepail/passkey-kit) (MIT) creates the passkey wallets and signs with them in the browser. [Playwright](https://github.com/microsoft/playwright) (Apache-2.0) drives headless Chromium. The registry and freight logic are original to DataRelay, on [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT) and the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0). Deposits call the API and the deployed escrows of [Trustless Work](https://docs.trustlesswork.com) and read the deployed oracle of [Reflector](https://github.com/reflector-network/reflector-contract) (MIT), with no code of either copied here. The globe draws [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land from [world-atlas](https://github.com/topojson/world-atlas). The [product brief](PRODUCT.md), the [design system](DESIGN.md) and the [brand assets](BRAND.md) cover the rest.

## License

[MIT](LICENSE)
