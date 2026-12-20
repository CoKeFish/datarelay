# Deploy an oracle project on Stellar Testnet

A project uses one precompiled [registry](registry/src/lib.rs) for its feeds and optionally one [freight consumer](freight/src/lib.rs). The CLI derives the addresses, uploads missing WASM, invokes constructors, installs rules, publishes the first readings and reads them back. A project can be deployed again without knowing the last transaction hash.

## Choose a workflow

Start at the repository root with Node 22.22, Rust 1.95, rustup and Stellar CLI 28.0.0. The contracts use Soroban SDK 28.0.0 with OpenZeppelin 0.8.0. They were tested on protocol 30.

```bash
npm ci
rustup target add wasm32v1-none
npm run contracts:test
npm run contracts:build
```

## Reproducible build

The checks below use separate references for the app and the parallel deployment. Run them from the repository root.

| Command | Inputs | What success establishes |
|---|---|---|
| `npm run contracts:reproduce` | Docker, the Rust sources and locked dependencies | Registry, Freight and the example Reader match the SHA-256 values of the [fixed Linux build](build-hashes.json). CI runs this check without contacting Stellar. |
| `npm run contracts:compare` | Output of the Docker build, Node dependencies and Testnet RPC | Both local binaries match the [parallel Registry and Freight](deployments/reproducible.json) byte for byte. All three deployed hashes, including Reader, match the pinned build. CI runs this on pushes to main. |
| `npm run contracts:verify` | Node dependencies, Testnet RPC and the [public manifest](deployments/bridge.json) | The WASM currently installed at each public contract ID hashes to the recorded value. This works without a compiler, local deployment or signing key. |
| `npm run contracts:build` followed by `npm run oracle:verify -- --published` | Native Rust and Stellar CLI, the public manifest and Testnet | Each local binary either matches exactly or passes the [function comparison](../src/same-program.ts). The verifier also checks the deployed hashes, rules and recorded observations. |

The [Dockerfile](build.Dockerfile) pins the Linux AMD64 image by digest, Stellar CLI 28.0.0, Rust 1.95.0, the target and the working directory. It uses `Cargo.lock` and exports only the three WASM files to `contracts/target/reproducible/`. The build context excludes identities, application data and previous artifacts. It requires access to the image and Rust package registries. To review an intentional contract change, build twice, compare the printed hashes and review any changes to `build-hashes.json` separately from changes to deployment records.

**The example Reader** was deployed from that Linux build, so its deployed hash, its [record](deployments/reader.json) and the build agree byte for byte. `npm run contracts:verify` checks it with the other two.

### Parallel Testnet proof

The [Linux build job](https://github.com/CoKeFish/datarelay/actions/runs/50592110228/job/156108093651) recorded the three pinned hashes. The parallel Registry and Freight use new addresses so existing app oracles, users and receipts are unaffected. The [proof](deployments/reproducible.json) records the installation, three published readings, a 623 test XLM payment and a failed retry. The wrong-category and outside-period rejections are simulations. Use `npm run testnet:verify -- contracts/deployments/reproducible.json` while the RPC retains these transactions.

To create another parallel example after building with Docker, run `npm run contracts:demo`. This command writes to Stellar Testnet using disposable Friendbot-funded keys held in memory. It checks both hashes before funding, publishes new public readings, pays with test XLM, submits a duplicate and writes `contracts/target/reproducible-proof.json`. Verify that file with `npm run testnet:verify -- contracts/target/reproducible-proof.json`. Each run uses fresh addresses and leaves the app configuration and checked-in proofs alone. The disposable project receives no scheduled updates, so its readings expire.

**Historical deployment.** A native build on Windows depends on the folder it runs in, so the result varies from one machine or folder to another. In the folder where the contracts were deployed, both binaries match byte for byte. Clean copies in other folders gave three results, all of which passed the function comparison: Registry with 5 or 6 of its 89 functions in other positions and Freight identical, or Registry identical and Freight with 2 of its 36 functions moved. Docker consistently produced 22,194 bytes for Registry versus 22,185 deployed, and Freight byte for byte. The Docker Registry fails the function comparison. After normalizing direct call indices and function numbers in a disassembly, one of the 89 function bodies still differed in its branch and load instructions. The nine-byte size difference alone cannot explain that change. Equivalence to the original Registry remains unproven. The verifier rejects differences it cannot explain and keeps the installed hash separate from the local hash.

### Inspect an existing deployment without signing

```bash
npm run oracle:verify -- --published
npm run oracle:verify -- --published contracts/templates/weather.json
npm run testnet:verify
```

The `--published` flag selects the public [bridge](deployments/bridge.json) or [weather](deployments/weather.json) snapshot even if you have another deployment locally. Without it the verifier prefers the local manifest under `.stellar/deployments/`. It compares the addresses, downloaded WASM hashes, administrator, consumer settings, publisher, full rules, versions, history and evidence. If a public snapshot has been superseded, the verifier checks its historical sequence. Feeds #1–#3 in the published bridge snapshot belong to that one-time deployment key and report `stale`, while the hosted service keeps newer public feeds updated in the same registry; a stale reading remains inspectable. The consumer can only quote eligible rates.

The separate transaction verifier checks the [payment record](deployments/settlement.json) through RPC while transaction history is retained. Neither read-only command requires a secret key.

### Install a project you control

```bash
npm run oracle:setup
npm run oracle:plan -- contracts/templates/bridge.json
npm run oracle:deploy -- contracts/templates/bridge.json
npm run oracle:publish -- contracts/templates/bridge.json
npm run oracle:verify -- contracts/templates/bridge.json
```

- **Setup** creates or reuses two dedicated Stellar CLI identities, `datarelay-test-owner-v1` and `datarelay-test-publisher-v1`. The CLI uses the OS credential store with configuration under `~/.config/datarelay-testnet`. Friendbot funds missing accounts. The tool stops if secure storage is unavailable. Keep these identities available for subsequent writes.
- **Plan** validates the file and prints the fields offline. It never signs. The default file is [bridge.json](templates/bridge.json). Use [weather.json](templates/weather.json) for a registry without payments.
- **Deploy** rebuilds the two artifacts. The owner signs deployment and configuration. The publisher signs a separate batch for feeds without readings. An unchanged installation sends zero transactions. Re-running deploy is safe after a partial installation. Do not run concurrent writers against the same identities.
- **Publish** refreshes all fields in one atomic batch. Any invalid member rejects the entire batch. A failed fetch leaves the previous accepted reading eligible until expiry unless an authorized account pauses the feed. There is no background scheduler.
- **Verify** reads chain state and simulates a quote when a current freight rate is available. It does not pay anyone.
- **Smoke** is an optional payment test for the local default bridge. Run `npm run oracle:publish` if needed, then `npm run oracle:smoke`. A disposable account pays test XLM to the project owner. Each run funds a different payer. The script deliberately submits a duplicate to verify error 101. Inspect `.stellar/deployments/settlement.json`.

The network is fixed to `https://soroban-testnet.stellar.org` with passphrase `Test SDF Network ; September 2015`. Deployment transactions use a fresh sequence number, simulated resource costs and a 100 test XLM fee ceiling per transaction. Do not reuse these project identities for Mainnet. Endpoints, evidence and public keys in the signed transactions are public.

### Create a new configuration

```bash
npm run oracle:init -- markets xlm eur
npm run oracle:plan -- contracts/templates/markets.json
npm run oracle:deploy -- contracts/templates/markets.json
```

The generator never overwrites an existing template. You can also download a template under **Testnet proof → Templates** or from a preset oracle's detail view. Pass the saved file path after `--`.

| Field | Meaning |
|---|---|
| `schema`, `network` | Use 1 and `testnet`. |
| `project` | Lowercase slug, up to 32 characters. Reuse it to recover an installation with the same owner. Change it to create a separate instance. |
| `freight` | Deploy the consumer for `container` or `ltl`. It uses the native test XLM Stellar Asset Contract. |
| `feeds` | One to eight entries. A name is unique per owner and registry. |
| `source` | One of `container`, `ltl`, `diesel`, `gas`, `temp`, `xlm` or `eur`. The CLI derives URLs and units from reviewed definitions. Browser-only custom API URLs cannot enter the server-side publisher. |
| `min`, `max`, `maxDelta` | Integers in the displayed scale. A freight delta of 1,000 permits a change of ten percentage points. |
| `maxAgeSeconds` | 60 to 604,800 seconds from observation time. This is separate from the service period. |

The rule hash binds the publisher's extraction definition, including a SHA-256 digest of the LF-normalized parser file. Bounds and publisher addresses are checked separately against contract state. A new source can be added under a new name. Reusing a name with changed settings fails. Deliberate rule revisions use the contract's owner-authorized `update_feed` path. The installer never upgrades code or removes a feed automatically.

## Ecosystem choices

| Reused building block | Reason |
|---|---|
| [Stellar CLI upload and deploy](https://developers.stellar.org/docs/tools/cli/cookbook/deploy-contract) and [Soroban constructors](https://developers.stellar.org/docs/build/smart-contracts/example-contracts/deployer) | A single WASM hash can back independent projects. The CLI derives each address from Testnet, the owner and the SHA-256 salt of `datarelay:v3:<project>:<registry or freight>`. Each instance is initialized at creation. An extra on-chain factory would add another administrator and contract to maintain. |
| [OpenZeppelin Access Control](https://docs.openzeppelin.com/stellar-contracts/access/access-control) and [Pausable](https://docs.openzeppelin.com/stellar-contracts/utils/pausable) | Admin authorization, two-step administrator handoff and a global emergency stop. Feed ownership and publisher permissions remain scoped to each feed. |
| [Stellar JS SDK and RPC](https://stellar.github.io/js-stellar-sdk/reference/network-rpc/) | Typed arguments from the WASM specification, simulation, resource fees, submission, polling and binary verification. Signing stays with the local CLI for managed deployments. |

A stable signing identity matters more than a saved JSON file. Losing the signer prevents future authorized writes. The scripts do not restore archived entries, rotate lost keys or extend TTL automatically. Testnet can reset. The contracts are unaudited.
