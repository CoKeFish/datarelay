# Passkey tests on a physical device and an Android emulator

We ran the same end-to-end passkey tests on both a physical device and an Android 16 emulator. In both runs, we created a passkey, deployed a wallet, signed in and authorized oracle registration. We then verified that the wallet owned the oracle and that Stellar Testnet recorded the first reading.

## Evidence from the Android emulator

**Result on December 20, 2026 UTC** · The [passkey wallet](https://stellar.expert/explorer/testnet/contract/CABYAO2422FYRJHBDG4GR7F3IBIGKFOJ5IZTT44JHV6T77POQEZ4LE4P) owns oracle **209**. The [DataRelay service](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) submitted the transactions and published the first EUR/USD observation. The [registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) returned **1.0704 USD per EUR** for sequence 1.

## Emulator setup

The [hosted app](https://datarelay-stellar.vercel.app/) ran in Chrome 134.0.6998.135 inside a clean Android 16 emulator (API 36, x86_64). Android's credential picker used [KeePassDX Libre 4.6.2](https://github.com/Kunzisoft/KeePassDX/releases/tag/4.6.2) with a local test vault and an emulator screen lock. The emulator had no signed-in Google account. The test used the Android credential flow and live Stellar Testnet transactions. The screenshots and transactions below come from the emulator run. This run did not cover biometric unlock or recovery on another device.

## Test steps for both environments

1. On the physical device or emulator, enable a screen lock and configure a passkey provider. For KeePassDX Libre, [select Chrome in privileged apps](https://github.com/Kunzisoft/KeePassDX/wiki/Passkeys).
2. Open the hosted app and choose **Launch app → Sign in → Create a passkey**. Save the test credential and complete verification. Note the wallet address under **Your wallet**.
3. Choose **Create oracle → FX → Review data**. Keep **Make it mine** selected, then choose **Create and publish**. Authorize the registry call with the same passkey.
4. Open the oracle and verify the first publication. Check that the registry lists the wallet from step 2 as the owner. Use the oracle ID from that run.

## Android emulator screenshots

After a page reload, the wallet session and oracle 209 remained visible.

| Android credential picker | Wallet | Publication | Oracle after reload |
|---|---|---|---|
| [![Android asks to create a passkey for DataRelay](create.png)](create.png) | [![Wallet address ending in Z4LE4P](owner.png)](owner.png) | [![First reading of oracle 209 confirmed](result.png)](result.png) | [![Oracle details, source and sequence](oracle.png)](oracle.png) |

The screenshots show local time in Bogotá, five hours behind UTC.

## Network evidence

| Time (UTC) | Ledger | Result |
|---|---|---|
| 03:30:41 | 6342757 | [Deployment](https://stellar.expert/explorer/testnet/tx/615b7694296c17bed926ba3746188443427b4cdd8d71a1c84a263e923aa1d768) returned wallet `CABYAO…Z4LE4P`. |
| 03:32:36 | 6342780 | [Registration](https://stellar.expert/explorer/testnet/tx/444b2b4fe753b28b75dcd825a5e08c69c18a2ca66f9a7a7d61f861db09ec8663) called `install_feeds` with that wallet as owner and authorizing address. The registry returned ID 209. |
| 03:32:41 | 6342781 | [Publication](https://stellar.expert/explorer/testnet/tx/d3c1c0090597afcf164cfe2a4fd6ae6869875d785ace53cd456ef9d9f4d3340f) called `publish_batch` with feed 209, sequence 1, and value 10704 at four decimal places. |

These read-only commands use the public service address and require no signing key. They depend on the test registry and its history still being available.

```sh
stellar contract invoke --network testnet --send=no --source-account GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6 --id CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY -- get_feed --id 209
stellar contract invoke --network testnet --send=no --source-account GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6 --id CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY -- get_history --id 209 --seq 1
```

Compare `owner` against `CABYAO2422FYRJHBDG4GR7F3IBIGKFOJ5IZTT44JHV6T77POQEZ4LE4P`. The publisher is a separate account. Check the rule's `decimals` (4) and `unit` (USD) against the historical value (10704). Later updates can change the latest sequence.
