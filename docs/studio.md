# Oracle Studio

Studio lets a consumer decide when to trust a reading. A policy belongs to the account that saved it and applies to one primary registry ID. Anyone can read a shared policy. Only its owner can change the rules. The underlying feed still has its own owner, publisher and schedule.

## Try the example

1. [Start the app locally](../README.md#run-it-locally) and open **Oracle Studio** or append `/#studio` to the local URL. Reading a policy needs no wallet.
2. Open **History**. The [configuration](https://stellar.expert/explorer/testnet/tx/d230f991bfb30694cf6c171ec0a337e8331c73be1280eb70aff804ee5ecd0679) required two of three publishers for Old Dominion oracle 208. The [first vote](https://stellar.expert/explorer/testnet/tx/84985fd3e1e7a13f87551f0ec207688d4b22e639550bab8c9839e3f67d5f2657) left sequence 1 pending. The [second vote](https://stellar.expert/explorer/testnet/tx/42aad891bb7d7a84c8dd914773b870e9407aa7e8ac290887e84ba64dd1db6d56) released 62.30%.
3. Check **Overview** for the current result. A newer sequence or expiry can make the historical example unavailable. Choose **Open my policy** to configure your own rules for the same feed, or open another published oracle by ID.

The example used one registered source and three disposable publisher keys run by one operator. It demonstrates signature enforcement. The [contract tests](../contracts/studio/tests/studio.rs) exercise multiple sources against a local registry. Independent operators must still verify the website and choose equivalent measurements.

## Choose checks

- **Basic** applies a minimum, maximum and age limit to the primary value. Registry expiry always applies. Enter age and time gap in seconds.
- **Verified** adds one or two reference feeds in **Sources**. Select an oracle or enter its ID. All sources need distinct registry source strings, matching category, unit and decimal precision, and the same effective start and end days. Check the actual market, location, unit and ownership yourself. Different source strings can point to the same provider.
- **Consensus** adds two to seven distinct publishers. A strict majority of at least two must sign. It can be used with a single source or together with references.

References must each be within the chosen time gap and absolute tolerance of the primary. With 62.30% and a tolerance of 0.50 percentage points, 62.80% passes and 62.81% blocks the reading. A passing policy returns the primary value unchanged.

**Save on Testnet** signs a new policy revision and clears prior votes. The contract checks the previous revision to prevent overwriting a newer edit. Drafts remain in the editor. Refreshing the tab checks Stellar again and leaves the publication schedule alone. Optional automatic checks run every one or five minutes while the tab is visible, pausing during edits, signing and the Consensus view.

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

For a new public Testnet deployment, install the [contract build tools](../README.md#build-and-verify-the-contracts) and run `npm run studio:deploy`. The script requires a current container reading for oracle 208. It generates temporary accounts, deploys a separate contract, tests the zero-, one- and two-vote results, simulates an unlisted signer and a duplicate vote, and saves public evidence in `contracts/target/studio-proof.json`. It leaves the checked-in deployment and app address unchanged.
