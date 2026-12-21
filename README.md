# DataRelay

**DataRelay lets teams building on Stellar turn any number published on a web page into an oracle their smart contract can read, without writing code.**

The page must be public and accept automated readers. Some sites refuse them, such as Bloomberg and Investing.com, and DataRelay [does not work around that](docs/limits.md).

[Watch the 3-minute video](https://youtu.be/DB-jZYfu1xs) · [Pitch deck (PowerPoint)](docs/DataRelay-pitch.pptx) · [Open DataRelay](https://drelay.vercel.app) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Verify on Testnet](#proof-on-testnet) · [Run locally](#run-it-locally)

[![DataRelay home screen with Create oracle, Try an example and sample feeds](docs/datarelay.png)](https://drelay.vercel.app)

## The problem

A Soroban contract cannot open a web page. A team that needs an exchange rate, a store price or a carrier's fee has to write a scraper, host it and keep it alive. [Refract](https://github.com/Refract-Protocol/refract-backend/issues/35), a project on Stellar, could show readings to its users while its claims contract lacked them, until the team [built a scheduled publisher](https://github.com/Refract-Protocol/refract-backend/pull/138).

Copying the number is not enough either. On December 17, 2026 one [carrier page](https://www.odfl.com/us/en/resources/fuel-surcharge.html) showed two fuel surcharges, 62.30% and 40.82%, for different shipments and weeks. On a 1,000 XLM order, the wrong row changes the surcharge by **214.80 XLM**. We have no report of a customer losing that amount. [The evidence](docs/problem-evidence.md) covers 10 public repositories.

With DataRelay you paste the address. An AI agent finds the numbers that matter on the page and gives their names and units. You pick one, check it and publish. The service keeps it updated. When the page changes or stops answering, it publishes nothing new, and a contract gets nothing once the last reading expires.

## Try it in 2 minutes

1. Open the [app](https://drelay.vercel.app) and choose **Try an example**. It opens the euro rates of the European Central Bank. Pick a currency, choose **Review data** and compare the value with the text of the page, under **Source evidence**.
2. Under **Who owns it?**, keep **Public**, which needs no sign-in. Public oracles are shared: if someone already asked for that number, you publish the next reading of the same oracle. When its last reading is less than a minute old, nothing new is sent and you see that one. For one of your own, choose **Mine, with a passkey** and **Create a passkey**: your fingerprint, face or PIN opens a Stellar wallet that owns it. Select **Create and publish**, then **View transaction**.
3. Choose **See a contract pay with an oracle**, then **Use the public container rate**. This example contract pays the fuel surcharge of a freight order. Choose **Wrong category** or **Expired rate** and select **Pay on Testnet with test XLM**: the contract refuses the order in a simulation, so nothing is sent. Choose **Valid order** and select it again: the contract reads the oracle and pays. **Test duplicate payment** shows it refuse to pay twice.

After publishing, the page also offers an optional deposit for the next updates, held in a Trustless Work escrow and priced with Reflector.

Then try a page of your own, the indicators of Chile (`https://mindicador.cl/api`) and the central bank of Türkiye (`https://www.tcmb.gov.tr/kurlar/today.xml`). The [walkthrough](docs/walkthrough.md) adds deposits, whole tables and an independent check of the source.

## Proof on Testnet

| What to check | Evidence |
|---|---|
| A contract paid 623 test XLM on a 1,000 XLM order with the container rate of oracle 208, the one **Payments** uses, and rejected a duplicate | [Payment](https://stellar.expert/explorer/testnet/tx/8d46c0a0d86e4a51e82ac777ca7d5eef417a1ec71601d3d3ac92e8297282a96d) · [Rejected retry](https://stellar.expert/explorer/testnet/tx/1e7db05f5eb13fd167e636798abe2a688068c7ef8fa29c425c97d04b865cd449) |
| A Samsung Galaxy S25 Ultra authorized oracle 210 and reopened the same wallet after sign-out | [Authorization](https://stellar.expert/explorer/testnet/tx/715d77711e2c24210436ebef0560b8634b4a138c951aafef1d101a7471896108) · [Phone and emulator evidence](docs/android-passkey/README.md) |
| [A contract of about 60 lines](contracts/reader/src/lib.rs) read oracle 72, the yen per euro of the European Central Bank, and refused a rule it did not trust | [Reading: 172.87](https://stellar.expert/explorer/testnet/tx/82c744882a151a67d58333129640c9900f5f11e71e8cf576ff18043133481575) · [Refused rule](https://stellar.expert/explorer/testnet/tx/b0afd4c51d92083d5cec8ef9e1f2744f2d98f885982dd7347d74c5c7557d4607) · [Contract](https://stellar.expert/explorer/testnet/contract/CCKP4AIZJZJOHD3ZIKCTDY3S7IXSYJJYYJCE6AP2NBTOP3RSXHRE6JCK) |
| [Oracle Studio](docs/studio.md) required two of three publishers to sign a reading. With one signature the reading stayed pending, and with two the contract accepted it | [Policy](https://stellar.expert/explorer/testnet/tx/e6a8e21c72d23c19c79f7bcffc9d9ace0aa7e018c24173db22d07226c5285a28) · [First signature](https://stellar.expert/explorer/testnet/tx/ef3f72f9b4da053f7ddd79e630f37cdd32e65d08aab2b0cb8fa233285db402db) · [Second signature](https://stellar.expert/explorer/testnet/tx/588d55e2e8c85133860f354e76a54364b9ba6f9bd566bc42f7fedcf94fbc3a66) |
| The payer approved one part of a deposit and recovered the rest | [Escrow](https://stellar.expert/explorer/testnet/contract/CAXM4UHW7GYBJJNHRS4FV6A25FLRSOPTJPQLIKQZPUHLBLGAYI3RJQVK) · [Transaction history](docs/walkthrough.md#a-deposit-pays-for-updates) |

**Stellar Testnet** · [Oracle Registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) · [Example consumer contract](https://stellar.expert/explorer/testnet/contract/CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4)

The [evidence tables](docs/walkthrough.md#proof-on-testnet) list the individual transactions, and the [deployment record](contracts/deployments/bridge.json) lists contracts, hashes and rules.

## How it works

1. **Read.** The [reader](docs/reading.md) records where the number is in a table, text, JSON or XML, never its value. [The agent](docs/hosting.md#the-agent) chooses what to offer and writes the name, unit and scale. It takes no part in later readings. An excerpt of the public page goes to OpenAI, or to another AI provider when OpenAI fails. A page drawn by scripts opens in a browser on our server.
2. **Publish.** The registry stores the rule, its hash and each reading. The service publishes changes and confirms values that stay the same. Each publication pays a network fee that varies with demand: 0.093 test XLM on December 18, 2026 and 0.124 on December 20. Review shows the fee of the moment, and [a deposit](docs/reading.md#what-updates-cost) can pay for it.
3. **Consume.** A contract calls `get_latest`, or `get_group_latest` for up to eight values. It gets nothing when the reading is too old.

[Oracle Studio](docs/studio.md) is an optional layer for contracts that want two sources to agree, or several publishers to sign. Copy the XLM/USD example to a draft to test a different tolerance without signing.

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

[contracts/reader](contracts/reader/src/lib.rs) is a complete contract of about 60 lines. Copy it with the [client of the registry](contracts/interface/src/lib.rs):

```rust
let registry = RegistryClient::new(&e, &registry);
if registry.get_feed(&feed).rule.rule_hash != rule_hash {
    panic_with_error!(&e, Error::OtherRule)
}
let Some(reading) = registry.get_latest(&feed) else {
    panic_with_error!(&e, Error::NoReading)
};
```

## What is real and what is not

Every reading, payment and deposit above happens on Stellar Testnet, with test assets only. The publisher reports the value and its time, and a hash ties each reading to the text it kept. That cannot prove what the website served. Pages that ask for a login or refuse automated readers are not read. The browser's test account pays deposits, not the passkey wallet. The agent, GPT-6 Sol, can get a name, a unit or a scale wrong, so the review shows all three before you publish. [Known limits](docs/limits.md) has the full list, next to the [measurements](docs/measurements.md) and [design decisions](docs/decisions.md).

## Run it locally

Use Node.js 22.22, npm 10 and Rust 1.95.0 with rustup:

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

`npm run lint`, `npm test` and `npm run build` check the app. It works without the AI agent: fixed rules suggest the numbers instead, the same ones every time. Without [the service and the browser](docs/walkthrough.md#run-the-service-and-the-browser-too) there is no **Who owns it?** step: the test account of your browser owns and publishes each oracle, and checks its page only while the tab is open. The service adds scheduled updates and passkeys, and the browser adds pages drawn by scripts. See also the [architecture](docs/architecture.md) and the [hosting guide](docs/hosting.md).

### Build and verify the contracts

With Stellar CLI 28.0.0:

```bash
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
npm run oracle:verify -- --published
```

The last command compares the contracts on Testnet with this code, without a key. A native build is usually not byte for byte the published one: the compiler names some functions after the folder it runs in, so a few of them change place, most often in the Registry. The command then compares the two programs function by function and passes when they are the same. [Historical deployment](contracts/DEPLOY.md#reproducible-build) lists the results we measured. It reports feeds #1–#3 as `stale`: they belong to the first deployment, which nobody updates. The [verification guide](contracts/DEPLOY.md#reproducible-build) covers the Docker build and its own [Testnet deployment](contracts/deployments/reproducible.json).

## Team and credits

Built by **Equipo Dinamita**, [@CoKeFish](https://github.com/CoKeFish) and [@delfinacorr](https://github.com/delfinacorr), for [Build Your Bridge](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon).

The registry, the example contracts, the reader and the app are original to DataRelay. They use [OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts) (MIT), the [Soroban SDK](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0), [Passkey Kit](https://github.com/kalepail/passkey-kit) (MIT) and [Playwright](https://github.com/microsoft/playwright) (Apache-2.0). Deposits call [Trustless Work](https://docs.trustlesswork.com) and read [Reflector](https://github.com/reflector-network/reflector-contract), with no code of either copied here. The globe draws [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) land from [world-atlas](https://github.com/topojson/world-atlas).

[MIT License](LICENSE)
