# Measured results

Every figure we quote, with how it was measured. The [README](../README.md) shows the main ones.

| What | Result | How it was measured |
|---|---|---|
| Creating and publishing one oracle from the browser | 11 s for a freight rate and 19 s for a web page, from the click to **Published on Stellar Testnet** | Two runs on the hosted demo on December 18, 2026 |
| Publishing a composite of three numbers | 15 to 18 s from the click to the confirmed transaction | Three runs on the hosted demo on December 17, 2026 |
| Fee to publish | 0.092 to 0.100 test XLM for one reading, and 0.275 to 0.300 for a composite of three in one transaction. The fee follows the rate of the network: on December 18 the same update, with the same resources, went from 0.094 to 0.100 | `fee_charged` of the publications of the service, read from Horizon on December 18, 2026 |
| A 5-minute oracle left alone | One publication every 5 minutes: 01:00:45, 01:05:45 and 01:10:45 UTC. Before the service counted a feed as due slightly early, it was one every 10 minutes | Transactions of the service account, read from Horizon on December 18, 2026 |
| The same oracle over eleven hours | 63 of 132 rounds published. In the other 69, between 06:20 and 12:20 UTC, the guard reported the page as changed and nothing was published | The log of the service on December 18, 2026, from 04:00 to 15:00 UTC |
| A publish request that arrives while the service runs its round | 4 of 4 published, in 14 to 19 s. Before the service signed one transaction at a time, the same test was refused | A local copy of the server with its clock fired without pause, on December 18, 2026 |
| A round with nothing due, over the 60 oracles of the registry | 2.2 to 2.7 s | Two calls to `POST /api/tick` on a local copy, on December 18, 2026 |
| Opening a page drawn by scripts | 2.7 to 3.4 s for the StellarExpert asset list. The idle browser holds 186 MB | Calls through the hosted demo and `docker stats` on December 17, 2026 |
| Cost of creating the registry | 29.78 test XLM, mostly 30 days of storage for its code | Simulation on Testnet on December 17, 2026 |
| Rust tests | 28 passed: 25 contract tests (17 Registry/Freight, 3 Reader, 5 Studio) and 3 core rule tests | `npm run contracts:test` on December 20, 2026 |
| TypeScript tests | 190 passed, including locale handling, suggestions, names and units, tables, deposits, passkeys, Studio and repeat payments | `npm test` on December 20, 2026 |
| Optimized WASM | 22,185 bytes registry and 11,022 bytes consumer | Stellar CLI 28.0.0 build on December 17, 2026 |
| What the directory shows | 20 rows for 206 oracles: they read 28 different numbers, and 20 of those had a reading in force | The **Explore** page of a local copy against the shared registry on December 18, 2026 |
| Gathering the whole registry for the directory | 9.1 s the first time for 189 oracles, then 50 ms from memory for a minute | Two calls to `GET /api/directory` on a local copy on December 18, 2026. Since December 20 the server gathers it when it starts and after every round, so a visitor does not wait for it |
| Creating a public oracle through the service | 11 s for one number and 11 s for a group of three. The same number asked for again took 2 s and gave the same oracle | Three runs on a local copy on December 18, 2026 |
| [Android passkey on the hosted app](android-passkey/README.md) | Wallet deployed at 03:30:41 UTC, oracle 209 registered at 03:32:36 and first observation published at 03:32:41 | Android 16 emulator, Chrome 134 and KeePassDX Libre. Checked the three Testnet transactions and read the registry on December 20, 2026 UTC. |
| Signing in with a new passkey | 7 s from the click to the wallet created on Testnet. An oracle owned by that wallet took 14 s, and a group of three 15 s | Two runs on a local copy with a virtual authenticator on December 18, 2026 |
| Size of the page | 2.4 MB in one file, up from 1.9 MB before the passkey library and its own copy of the Stellar SDK | `npm run build` on December 18, 2026 |
| Opening a deposit | 20 s from the first transaction to the money in the escrow: two accounts funded, test USDC bought, the escrow created and the deposit sent. Creating the escrow cost the service 0.174 test XLM and sending the deposit cost the payer 0.069 | Ledger times and `fee_charged` of the deposit on oracle 34, read from Horizon on December 20, 2026 |
| Taking back a part of a deposit | 10 to 14 s for each part, which takes two transactions of the payer. Of a part of 0.08 test USDC, 0.07976 came back: Trustless Work keeps 0.3% | Four parts returned from a local copy on December 20, 2026, and the balance of the payer on Horizon |
| What the service collects for a part | 0.01994 test USDC of a part of 0.02, after the 0.3% of Trustless Work | The balance of the service account of a local copy on December 20, 2026 |
| A source that refused the reader | Diesel and gasoline went unread on the hosted demo for about 30 hours, from December 18 to 20, 2026. From the server, their site answered 403 to `DataRelay` and to the default name of Node, and 200 to `DataRelay/1.0` | Requests from the container of the server on December 20, 2026, and the age of oracles 24 and 27 |
| Bringing the public container rate to the payments page | 10 s from the click to an order ready to pay | One run on a local copy on December 20, 2026 |
| The fee of one publication over two days | 0.0933 test XLM on December 18, 2026 and 0.1121 on December 20, for the same transaction: one reading, 1,094,156 instructions, 1,160 bytes written and the same entries. Only the resource fee changed, from 1,077,035 to 1,293,253 stroops | The envelopes of two publications of the service, decoded with the Stellar CLI, and `fee_charged` from Horizon |
| A build of the registry in another folder | The same size, 22,185 bytes, and another hash. Types, imports, exports, data and interface were equal byte for byte, and 5 of its 89 functions sat at another place. The freight contract came out identical | A clean copy built with Stellar CLI 28.0.0 on December 20, 2026, compared with the contracts downloaded from Testnet |
| A 5-minute oracle left alone, when every check was still published | On December 18, 2026 it paused for six hours: the guard reported the page as changed in 69 of 132 rounds | The log of the service, from 04:00 to 15:00 UTC |
