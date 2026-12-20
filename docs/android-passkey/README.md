# Passkey tests on a physical device and an Android emulator

We ran the same end-to-end passkey tests on both a physical device and an Android 16 emulator. In both runs, we created a passkey, deployed a wallet, signed in and authorized oracle registration. We then verified that the wallet owned the oracle and that Stellar Testnet recorded the first reading.

## Samsung Galaxy S25 Ultra

On December 20, 2026 UTC, Chrome 159.0.8154.107 on a physical Samsung Galaxy S25 Ultra (SM-S938B, Android 17) opened the [hosted app](https://datarelay-stellar.vercel.app/). The [wallet](https://stellar.expert/explorer/testnet/contract/CAC4N37ZKXOYQBP5ZRP6YKMHFHGIXPPNO6ZIB5MUUE267DBIZ4JDZEGN) authorized and owns **oracle 210**. After signing out and choosing **I already have one** on the same phone, we saw the same wallet address and active oracle again.

We selected **Exchange rates → USD → Review data**, kept **Make it mine** checked and authorized registration with the passkey on the phone.

| Wallet | Ownership selected | First publication | Source and sequence |
|---|---|---|---|
| [![Wallet ending in JDZEGN](s25-wallet.png)](s25-wallet.png) | [![Make it mine selected for the USD row](s25-review.png)](s25-review.png) | [![First reading confirmed for oracle 210](s25-result.png)](s25-result.png) | [![ECB source, feed 210 and sequence 1](s25-oracle.png)](s25-oracle.png) |

| Before sign-out | Signed out | Signed back in | Restored dashboard |
|---|---|---|---|
| [![Test account with oracle 210](s25-desk.png)](s25-desk.png) | [![Sign-in options after signing out](s25-signed-out.png)](s25-signed-out.png) | [![Same wallet ending in JDZEGN](s25-returned.png)](s25-returned.png) | [![Wallet prefix CAC4N3 and active oracle 210](s25-restored.png)](s25-restored.png) |

The screenshots cover the app after credential creation. Android handled user verification on the phone. We did not record the unlock method or test recovery on another device.

| Time (UTC) | Ledger | Stellar Testnet result |
|---|---|---|
| 04:30:11 | 6343471 | [Deployment](https://stellar.expert/explorer/testnet/tx/c60f66f3ce21e39f8efb096ca7976522bcd5834ae7989f73428a476d70c728a3) returned `CAC4N3…JDZEGN`. |
| 04:33:21 | 6343509 | [Registration](https://stellar.expert/explorer/testnet/tx/715d77711e2c24210436ebef0560b8634b4a138c951aafef1d101a7471896108) used that wallet as both the authorizing address and owner in `install_feeds`. The registry returned 210. |
| 04:33:26 | 6343510 | [First publication](https://stellar.expert/explorer/testnet/tx/7f0b88fa348c364823e663b1708da5cc0c703664e17e4eb6f37f1f581e365d61) recorded sequence 1 for feed 210 through `publish_batch`. |

We checked `get_feed` and `get_history` with the [read-only commands below](#registry-checks). The ECB table's USD row supplied **1.0704**. The web rule stores `1070400` with six decimal places and labels its unit `unitless`. The USD label comes from the source row.

## Evidence from the Android emulator

**Result on December 20, 2026 UTC** · The [passkey wallet](https://stellar.expert/explorer/testnet/contract/CABYAO2422FYRJHBDG4GR7F3IBIGKFOJ5IZTT44JHV6T77POQEZ4LE4P) owns oracle **209**. The [DataRelay service](https://stellar.expert/explorer/testnet/account/GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6) submitted the transactions and published the first EUR/USD observation. The [registry](https://stellar.expert/explorer/testnet/contract/CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY) returned **1.0704 USD per EUR** for sequence 1.

## Emulator setup

The [hosted app](https://datarelay-stellar.vercel.app/) ran in Chrome 134.0.6998.135 inside a clean Android 16 emulator (API 36, x86_64). Android's credential picker used [KeePassDX Libre 4.6.2](https://github.com/Kunzisoft/KeePassDX/releases/tag/4.6.2) with a local test vault and an emulator screen lock. The emulator had no signed-in Google account. The test used the Android credential flow and live Stellar Testnet transactions. The screenshots and transactions below come from the emulator run. This run did not cover biometric unlock or recovery on another device.

## Test steps for both environments

1. On the physical device or emulator, enable a screen lock and configure a passkey provider. For KeePassDX Libre, [select Chrome in privileged apps](https://github.com/Kunzisoft/KeePassDX/wiki/Passkeys).
2. Open the hosted app and choose **Launch app → Sign in → Create a passkey**. Save the test credential and complete verification. Note the wallet address under **Your wallet**.
3. Select a source and a reading, then choose **Review data**. Under **Who owns it?**, keep **Mine, with a passkey** selected (**Make it mine** in the captures below), then choose **Create and publish**. Authorize the registry call with the same passkey.
4. Open the oracle and verify the first publication. Check that the registry lists the wallet from step 2 as the owner. Use the oracle ID from that run.

## Android emulator screenshots

After a page reload, the wallet session and oracle 209 remained visible.

| Android credential picker | Wallet | Publication | Oracle after reload |
|---|---|---|---|
| [![Android asks to create a passkey for DataRelay](create.png)](create.png) | [![Wallet address ending in Z4LE4P](owner.png)](owner.png) | [![First reading of oracle 209 confirmed](result.png)](result.png) | [![Oracle details, source and sequence](oracle.png)](oracle.png) |

The screenshots show local time in Bogotá, five hours behind UTC.

## Emulator network evidence

| Time (UTC) | Ledger | Result |
|---|---|---|
| 03:30:41 | 6342757 | [Deployment](https://stellar.expert/explorer/testnet/tx/615b7694296c17bed926ba3746188443427b4cdd8d71a1c84a263e923aa1d768) returned wallet `CABYAO…Z4LE4P`. |
| 03:32:36 | 6342780 | [Registration](https://stellar.expert/explorer/testnet/tx/444b2b4fe753b28b75dcd825a5e08c69c18a2ca66f9a7a7d61f861db09ec8663) called `install_feeds` with that wallet as owner and authorizing address. The registry returned ID 209. |
| 03:32:41 | 6342781 | [Publication](https://stellar.expert/explorer/testnet/tx/d3c1c0090597afcf164cfe2a4fd6ae6869875d785ace53cd456ef9d9f4d3340f) called `publish_batch` with feed 209, sequence 1, and value 10704 at four decimal places. |

## Registry checks

These read-only commands use the public service address and require no signing key. They depend on the test registry and its history still being available. Use feed ID 210 for the Samsung or 209 for the emulator.

```sh
stellar contract invoke --network testnet --send=no --source-account GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6 --id CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY -- get_feed --id 210
stellar contract invoke --network testnet --send=no --source-account GD6GYROF7S5LXGYPQ7ZDVL6AQ6P2C3KVTC6AEFOPBTM77ZFATDVEGRG6 --id CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY -- get_history --id 210 --seq 1
```

Compare the returned `owner` and sequence 1 against the corresponding row. The publisher is a separate account. Later updates can change the latest sequence.

| Feed | Expected owner | Value | Decimals | Unit |
|---|---|---|---|---|
| 210 | `CAC4N37ZKXOYQBP5ZRP6YKMHFHGIXPPNO6ZIB5MUUE267DBIZ4JDZEGN` | 1070400 | 6 | unitless |
| 209 | `CABYAO2422FYRJHBDG4GR7F3IBIGKFOJ5IZTT44JHV6T77POQEZ4LE4P` | 10704 | 4 | USD |
