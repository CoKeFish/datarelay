# Oracle Studio

Studio lets a consumer decide when to trust a reading. A policy belongs to the account that saved it and applies to one primary registry ID. Anyone can read a shared policy. Only its owner can change the rules. The underlying feed still has its own owner, publisher and schedule.

## Try the example

1. Open [Oracle Studio](https://datarelay-stellar.vercel.app/#studio). Reading a policy needs no wallet. It shows the price of XLM in dollars from Coinbase (oracle 227), checked against Bitstamp (oracle 228). The contract returns the reading only while the two agree within 0.003 USD. The service keeps both updated, so the result is current. A source that stops, or a larger difference, withholds it.
2. Open **History**. The policy [started](https://stellar.expert/explorer/testnet/tx/e6a8e21c72d23c19c79f7bcffc9d9ace0aa7e018c24173db22d07226c5285a28) requiring two of three publishers as well. The [first vote](https://stellar.expert/explorer/testnet/tx/ef3f72f9b4da053f7ddd79e630f37cdd32e65d08aab2b0cb8fa233285db402db) left the reading pending and the [second](https://stellar.expert/explorer/testnet/tx/588d55e2e8c85133860f354e76a54364b9ba6f9bd566bc42f7fedcf94fbc3a66) released it. The owner then [dropped the signatures](https://stellar.expert/explorer/testnet/tx/ad5585bd31918b6e975b9abe25018c9f338ddffd8098508aa071a82fc8728c5f), because votes cover a single reading and nobody signs the next one.
3. In this build, **Copy example to draft** carries both sources and the 0.003 USD tolerance into an editable preview. Change the allowed difference to see how the comparison changes. Copying a draft requires no signature. **Start with the primary source** starts from Coinbase alone. If you already have a browser account, **Open my policy** loads your own settings.
4. Try a negative difference. The message links to the field that needs attention, even from another tab. Set the difference back to 0.003 and use **Refresh** to fetch new readings while keeping the draft.
5. Search for another oracle by name, domain or ID. Selecting the current ID keeps the same policy and draft. Pressing Enter selects the first result and closes the menu. Searching for XLM/USD, XLM USD or XLM-USD finds the same market.

An earlier example, on the Old Dominion rate of oracle 208, is the first proof of the contract: its [configuration](https://stellar.expert/explorer/testnet/tx/d230f991bfb30694cf6c171ec0a337e8331c73be1280eb70aff804ee5ecd0679), the [first vote](https://stellar.expert/explorer/testnet/tx/84985fd3e1e7a13f87551f0ec207688d4b22e639550bab8c9839e3f67d5f2657) and the [second](https://stellar.expert/explorer/testnet/tx/42aad891bb7d7a84c8dd914773b870e9407aa7e8ac290887e84ba64dd1db6d56), which released 62.30%. It stops being accepted when that oracle publishes again.

In both, one operator ran every account. They demonstrate that the contract enforces signatures and differences. The [contract tests](../contracts/studio/tests/studio.rs) exercise more sources against a local registry. Independent operators must still verify the website and choose equivalent measurements.

## Choose checks

- **One source** applies a minimum, maximum and age limit to the primary value. Registry expiry always applies. Enter age and time gap in seconds.
- **Sources** lets you add one or two reference feeds. Select an oracle or enter its ID. All sources need distinct registry source strings, matching category, unit and decimal precision, and the same effective start and end days. When the browser can identify different base assets from the URL or JSON path, it hides incompatible suggestions and rejects their IDs before changing the draft. It also blocks saving or voting on an existing mismatch. This check has limited coverage. Check the actual market, location, unit and ownership yourself. Different source strings can point to the same provider.
- **Consensus** adds two to seven distinct publishers. A strict majority of at least two must sign. It can be used with a single source or together with references.

References must each be within the chosen time gap and absolute tolerance of the primary. With 62.30% and a tolerance of 0.50 percentage points, 62.80% passes and 62.81% blocks the reading. A passing policy returns the primary value unchanged.

Studio shows which readings expired, their age and how far each exceeds the tighter of the policy and registry limits. A reading at the exact limit still passes the age check. The preview uses the browser clock. The contract uses ledger time. When the registry withholds a reading, Studio can look up its last publication time for the current version. Historical values never enter a comparison or vote.

**Save on Testnet** signs a new policy revision and clears prior votes. The contract checks the previous revision to prevent overwriting a newer edit. You can save a valid policy that rejects the current reading. Fix any invalid fields before saving.

Drafts stay in memory when you visit another part of the app in the same tab. On return, Studio checks fresh readings and rule versions. Reloading or closing the browser page clears the drafts. Optional automatic checks run every one or five minutes while the tab is visible, pausing during edits, signing and the Consensus view. These checks leave the publication schedule alone.

## Collect votes

1. Each participant opens the app in a separate browser profile, selects **Get test address** and shares only the public G address. The browser keeps a disposable Testnet key in local storage, separate from the passkey wallet. Friendbot supplies test XLM for fees. Clearing that storage loses access to the account. Never use real funds.
2. The policy owner opens **Consensus**, selects **Add publishers**, enters the public addresses, chooses the threshold and saves. The owner can also be a listed publisher.
3. Copy **Share policy link** and send it to the listed publishers. Each opens it in the profile that holds their key, checks the source independently, enters the observed value and chooses **Sign vote on Testnet**. A different value leaves signing disabled.
4. Refresh **Overview**. **History** separates this tab's recent checks from the last 16 successful configuration changes and votes stored by Soroban. Failed transactions do not append records.

A vote covers the policy revision, primary value and every source sequence. Each publisher can vote once per round. Any source update requires fresh votes even if the price stays the same. A change to a registry rule requires the policy owner to review and save the policy again.

## Consume a reading

Call `get_latest(owner, id, revision)` on [Oracle Studio](https://stellar.expert/explorer/testnet/contract/CBLQLZUFR6SHJG4UTNGD733XVNAMIF64JT3BXKQM3BA4SSPDVA3CZ2CC). Pin all three arguments when agreeing to terms. The link opens the latest policy for that owner and ID. The call shown in Overview includes the saved revision.

Treat `None` as a stop condition. The [contract](../contracts/studio/src/lib.rs) rechecks the registry, source versions, policy revision, comparison limits and any required votes on each read. Consumers that still call the registry directly, including existing freight payments, keep their original behavior.

## Verify or reproduce

Run `npm run studio:verify` for a read-only check of the deployed WASM hash, registry address, saved policy, signed round, history and available transaction records against [studio.json](../contracts/deployments/studio.json). RPC nodes can discard old transaction records. Testnet resets or storage expiry can also remove the example. The pinned Docker comparison covers Registry, Freight and Reader separately.

For a new public Testnet deployment, install the [contract build tools](../README.md#build-and-verify-the-contracts) and run `npm run studio:deploy`. The script requires a current container reading for oracle 208. It generates temporary accounts, deploys a separate contract, tests the zero-, one- and two-vote results, simulates an unlisted signer and a duplicate vote, and saves public evidence in `contracts/target/studio-proof.json`. It leaves the checked-in deployment and app address unchanged. `node scripts/studio.mjs --example 227 228` creates another policy like the one the app opens with, on two oracles priced in dollars.
