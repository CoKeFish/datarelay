# DataRelay

**DataRelay lets teams building on Stellar turn any number published on a web page into an oracle their smart contract can read, without writing code.**

[Open DataRelay](https://datarelay-stellar.vercel.app) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Verify on Testnet](#proof-on-testnet) · [Run locally](#run-it-locally)

[![DataRelay home screen with Create oracle, Try an example and sample feeds](docs/datarelay.png)](https://datarelay-stellar.vercel.app)

On December 17, 2026, [Old Dominion](https://www.odfl.com/us/en/resources/fuel-surcharge.html) showed two fuel surcharges on one page: 62.30% for ODFL 705 containers on December 16–22 and 40.82% for less-than-truckload shipments on December 23–29 ([saved readings](contracts/deployments/settlement.json)). On a 1,000 XLM base, choosing the wrong row changes the surcharge by **214.80 XLM**.

DataRelay lets you choose the row, check it against the page and publish a rule that a Soroban contract can read. The [freight example](contracts/freight/src/lib.rs) pays only with the rate of the right row and week. The same works for exchange rates, store prices or any other public number.

Built for [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon) on Stellar Testnet.

## Try it in 2 minutes

1. Choose **Try an example** in the [app](https://datarelay-stellar.vercel.app). Keep **Container · ODFL 705** selected and choose **Review data**. Check the tariff and both dates in **Source evidence**.
2. Select **Create and publish**. If the service finds an existing oracle, compare the web reading with its last confirmed value. Choose **Try a payment with oracle #…** and check that **Rate oracle** shows the same ID.
3. Choose **Verify source**. The browser compares the carrier's rate and dates with the reading for the service day on Stellar. If the carrier blocks the request, open its page and paste the complete rate into the local comparison. The result identifies pasted text explicitly.
4. Choose **Wrong category** and **Pay on Testnet with test XLM**. The order should fail. Choose **Valid order**, pay and open the receipt. Select **Test duplicate payment** to see the contract refuse the same order twice.

The browser uses a disposable account. Never send real funds to it. The [walkthrough](docs/walkthrough.md) also covers currency tables, passkeys and deposits.

## Proof on Testnet

| What to check | Evidence |
|---|---|
| A contract paid 623 test XLM on a 1,000 XLM order and rejected a duplicate | [Payment](https://stellar.expert/explorer/testnet/tx/cbb9259d93b2187ca3fbaf5b942ab22ccfc46ba76d170ef847d9446019867f02) · [Rejected retry](https://stellar.expert/explorer/testnet/tx/5e6698d43bd8094d3399a31e5fe2f82ff6305be5d47d60b783d34cf07e25145b) |
| A Samsung Galaxy S25 Ultra authorized oracle 210 and reopened the same wallet after sign-out | [Authorization](https://stellar.expert/explorer/testnet/tx/715d77711e2c24210436ebef0560b8634b4a138c951aafef1d101a7471896108) · [Phone and emulator evidence](docs/android-passkey/README.md) |
| [A contract of about 60 lines](contracts/reader/src/lib.rs) read oracle 72, the yen per euro of the European Central Bank, and refused a rule it did not trust | [Reading: 172.87](https://stellar.expert/explorer/testnet/tx/82c744882a151a67d58333129640c9900f5f11e71e8cf576ff18043133481575) · [Contract](https://stellar.expert/explorer/testnet/contract/CCKP4AIZJZJOHD3ZIKCTDY3S7IXSYJJYYJCE6AP2NBTOP3RSXHRE6JCK) |
| The payer approved one part of a deposit and recovered the rest | [Escrow](https://stellar.expert/explorer/testnet/contract/CAXM4UHW7GYBJJNHRS4FV6A25FLRSOPTJPQLIKQZPUHLBLGAYI3RJQVK) · [Transaction history](docs/walkthrough.md#a-deposit-pays-for-updates) |

**Stellar Testnet** · [Oracle Registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) · [Example consumer contract](https://stellar.expert/explorer/testnet/contract/CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4)

The [deployment record](contracts/deployments/bridge.json) lists the contract IDs, WASM hashes and rules. The [evidence tables](docs/walkthrough.md#proof-on-testnet) link to individual transactions. These are historical results. Live values and network fees change.

### Reproduce a payment from the Docker build

A [separate Testnet deployment](contracts/deployments/reproducible.json) runs the pinned Registry and Freight binaries. It [paid 623 test XLM](https://stellar.expert/explorer/testnet/tx/b6a5e453befb11f1e674226af6b5ac379df27d45e3ce4c9f8b0002e79bd44395) and [rejected a duplicate](https://stellar.expert/explorer/testnet/tx/d9df3fd5e1afae96556cd878e6c0f3e5e99577a92b829e9e7c52c2903d513edc). Run `npm run contracts:reproduce` and `npm run contracts:compare` to compare both files byte for byte with Testnet. The app retains the original registry and its feed IDs. Its [historical build difference](contracts/DEPLOY.md#reproducible-build) remains documented.

## Evidence of the problem

[DT1 Logistics](https://github.com/DT1logistics/dt1-tms/pull/29) tests that a Sunday shipment keeps its week's fuel rate once Monday's rate appears. On Stellar, [Refract](https://github.com/Refract-Protocol/refract-backend/issues/35) could show readings to users while its claims contract lacked the data. The team [added a scheduled publisher](https://github.com/Refract-Protocol/refract-backend/pull/138).

[Review the evidence from 10 public repositories and reproduce DataRelay's service date test](docs/problem-evidence.md).

## How it works

The reader records where each number is in a table, text or JSON response. The service checks the source on schedule, publishes changes and confirms unchanged values before they expire. If the page stops answering or a reading fails its checks, it publishes nothing ([reading rules](docs/reading.md)).

Each publication costs a network fee, about 0.11 test XLM, and an optional deposit in a Trustless Work escrow can pay for it ([costs and deposits](docs/reading.md#what-updates-cost)).

The registry stores a versioned rule and its readings on Stellar. A contract calls `get_latest` for one value or `get_group_latest` for up to eight. The freight contract checks the shipment type, service date and freshness, then pays and records a receipt in one transaction.

## Why Stellar

Soroban lets any number of contracts read one versioned reading and apply their own rules to it. The rule, its hash and the reading are stored together on-chain, so a consumer can refuse a reading that is too old or that comes from a rule it did not agree to.

| Stellar tool | What it does here | Code |
|---|---|---|
| Soroban SDK and OpenZeppelin Stellar Contracts | The Oracle Registry, its pause, and the contracts that read it | [Registry](contracts/registry/src/lib.rs) · [Freight](contracts/freight/src/lib.rs) · [Reader](contracts/reader/src/lib.rs) |
| JS SDK, Stellar RPC and Friendbot | The service registers and publishes; the browser pays with a disposable test account | [Service](server/service.ts) · [Browser](src/testnet.ts) |
| [Passkey Kit](https://github.com/kalepail/passkey-kit) | A passkey wallet owns the oracles of its user | [Wallet](src/wallet.ts) |
| [Trustless Work](https://docs.trustlesswork.com) | An escrow holds the deposit that pays for updates | [Deposits](server/deposit.ts) |
| [Reflector](https://reflector.network) | The price of XLM in dollars, to quote a deposit | [Price](server/reflector.ts) |

## Read an oracle from your contract

[contracts/reader](contracts/reader/src/lib.rs) is a complete contract of about 60 lines. It refuses a feed with no reading in force, or one that now follows another rule than the one it trusts:

```rust
let registry = RegistryClient::new(&e, &registry);
if registry.get_feed(&feed).rule.rule_hash != rule_hash {
    panic_with_error!(&e, Error::OtherRule)
}
let Some(reading) = registry.get_latest(&feed) else {
    panic_with_error!(&e, Error::NoReading)
};
```

The [deployed reader](https://stellar.expert/explorer/testnet/contract/CCKP4AIZJZJOHD3ZIKCTDY3S7IXSYJJYYJCE6AP2NBTOP3RSXHRE6JCK) read oracle 72: [172.87 yen per euro](https://stellar.expert/explorer/testnet/tx/82c744882a151a67d58333129640c9900f5f11e71e8cf576ff18043133481575). It is byte for byte the pinned Docker build, which `npm run contracts:reproduce` repeats. Copy it with the [client of the registry](contracts/interface/src/lib.rs).

## Oracle Studio

The [Studio walkthrough](docs/studio.md) explains how to compare the observed difference with the allowed limit, copy the example into a draft and test a stricter rule before signing.

Open [Oracle Studio](https://datarelay-stellar.vercel.app/#studio) to try the optional [advanced view](docs/studio.md). Compare up to three registered sources, set limits or require signed votes. The original creation and payment flows stay the same. Consumers opt in by calling the [Studio contract on Testnet](https://stellar.expert/explorer/testnet/contract/CBLQLZUFR6SHJG4UTNGD733XVNAMIF64JT3BXKQM3BA4SSPDVA3CZ2CC) with a policy owner, oracle ID and revision.

It opens with the price of XLM from Coinbase, accepted while Bitstamp agrees within 0.003 USD. Before that, the same policy needed two of three signatures: the [first vote](https://stellar.expert/explorer/testnet/tx/ef3f72f9b4da053f7ddd79e630f37cdd32e65d08aab2b0cb8fa233285db402db) left the reading pending and the [second](https://stellar.expert/explorer/testnet/tx/588d55e2e8c85133860f354e76a54364b9ba6f9bd566bc42f7fedcf94fbc3a66) released it. One test runner controlled every account. Run `npm run studio:verify` to check the [deployment record](contracts/deployments/studio.json).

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

Open the URL printed by Vite. For scheduled updates and pages drawn by scripts, [start the service and the browser](docs/walkthrough.md#run-the-service-and-the-browser-too). `npm run lint`, `npm test` and `npm run build` check the app. The [architecture](docs/architecture.md) and [hosting guide](docs/hosting.md) cover the rest.

### Build and verify the contracts

With Stellar CLI 28.0.0 installed, run

```bash
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
npm run oracle:verify -- --published
```

Verification reads Testnet without a signing key. Feeds #1–#3 in the initial deployment snapshot report `stale` because they belong to that one-time deployment key, while the hosted service keeps newer public feeds current in the same registry. A native build matches the deployed contracts byte for byte or passes a [function comparison](src/same-program.ts), depending on the folder it runs in. `npm run contracts:verify` checks the three deployed hashes, and the [verification guide](contracts/DEPLOY.md#reproducible-build) gives the scope of each check.

## Prior work and credits

[Passkey Kit](https://github.com/kalepail/passkey-kit) (MIT) creates the passkey wallets and signs with them in the browser. [Playwright](https://github.com/microsoft/playwright) (Apache-2.0) drives headless Chromium. The registry and freight logic are original to DataRelay, on [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT) and the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0). Deposits call the API and the deployed escrows of [Trustless Work](https://docs.trustlesswork.com) and read the deployed oracle of [Reflector](https://github.com/reflector-network/reflector-contract) (MIT), with no code of either copied here. The globe draws [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land from [world-atlas](https://github.com/topojson/world-atlas). The [product brief](PRODUCT.md), the [design system](DESIGN.md) and the [brand assets](BRAND.md) cover the rest.

## License

[MIT](LICENSE)
