# DataRelay contracts

The workspace produces two WASM files. The interface crate contains shared Rust types and a read-only client. The [core crate](../crates/core/src/lib.rs) holds the publication limits and the payment rule, which the browser simulator also runs. See the [template deployment guide](DEPLOY.md) for installation, updates and verification from the project root.

## Oracle Registry

| Method | Authority and effect |
|---|---|
| `install_feeds(owner, specs)` | The owner signs one to eight named rules as an atomic set. Identical rules reuse their IDs. Duplicate names or changes under the same name reject the batch. |
| `create_group(owner, name, rules)` | The owner signs two to eight rules. One transaction creates their feeds and the composite oracle that reads them together. |
| `get_group(id)`, `get_group_latest(id)`, `group_count()` | The members of a composite oracle, and the current reading of each in order. A member that is stale, paused or unpublished leaves a gap. An unknown ID raises error 16. |
| `feed_id(owner, name)` | Find the ID of a named installation. Anonymous feeds registered with `register_feed` have no name. |
| `admin()`, `offer_admin(successor, deadline)`, `accept_admin()` | OpenZeppelin enforces a two-step transfer of the emergency role. The deadline is a ledger number. Transferring this role preserves feed ownership. |
| `register_feed(owner, rule)` | The owner signs a configuration and receives a new numeric ID. |
| `update_feed(id, expected_version, rule)` | The current owner signs the replacement. The contract increments the version and waits for a fresh observation. |
| `publish(publisher, reading)` | The designated address signs the reading. The sequence starts at one and must advance by exactly one across revisions. |
| `publish_batch(publisher, readings)` | One signer can submit one to eight observations atomically. Each feed verifies its publisher. |
| `get_feed(id)`, `get_rule(id, version)` | Retrieve current metadata or an archived rule. |
| `get_latest(id)` | Returns the eligible observation or None while unavailable, stale or paused. An unknown ID raises error 1. |
| `get_for_day(id, day)` | Returns the newest reading whose service period includes the day, among the last 12 periods of the active rule. None while `get_latest` is None. |
| `feed_count()` | Number of feeds, which is also the newest ID. |
| `get_history(id, seq)` | Retrieves an observation for audit even if ineligible for settlement. |
| `pause_feed(id, caller)`, `resume_feed(id)` | The owner or publisher can pause. Only the owner can resume. A fresh publication is required. |
| `set_emergency(stopped)`, `emergency()` | The deployment administrator controls OpenZeppelin's global pause. Reads of history remain possible. |

The source URL and rule hash identify the owner-approved extraction rule. The publishers hash a [JSON definition](../src/rule.ts) containing the source, category, unit, decimals and parser file digest. A rule for any other address has category `web`. Its source already holds the address and the position of the number, so it replaces the digest with a format number. It separately hashes each excerpt. The contract checks signatures, version, sequence, nonzero hashes, strictly increasing observation times, freshness, configured range and absolute maximum change in scaled units. Rules can differ per feed. Only a new rule version resets the change baseline. A rejected transaction reverts all its changes. If a source fails, the publisher must call `pause_feed` separately to invalidate the last accepted reading before its age limit.

## Freight Consumer

The constructor fixes the registry and token addresses. `settings()` returns both. The payer authorizes the entire order passed to `settle(order)`. The read-only `quote(order)` applies the same checks. The consumer verifies the rule hash, version, sequence, category, percentage scale, service period, reading age, order expiry and spending cap. No private key is held by either contract.

- Service days are inclusive UTC day numbers since 1970-01-01. A generic reading with dates 0/0 cannot settle freight.
- Observation timestamps and order expirations are Unix seconds. The earlier of the order and feed freshness limits applies to the last check of the source. The rate itself is the one published for the service day, which can be older.
- The categories are `container` and `ltl`. Unit `percent` with two decimals represents 62.30% as 6,230. The surcharge is the checked product of the base and rate divided by 10,000, rounded down in token base units. The consumer rejects overflow and zero transfers.
- The receipt key combines payer and order ID. Read `receipt(payer, id)` for the authorized order, evidence digest, amount and settlement time. A second settlement raises error 101 even if other fields change. An unsuccessful token transfer rolls back the receipt.

## Operations and limits

The registry counter, emergency controls and consumer settings use instance storage. Per-feed state, rules, readings and receipts use persistent storage. Every write [renews](interface/src/ttl.rs) the contract and the entries it touches for 30 days. Renewing the code of the registry costs about 30 test XLM and falls on whoever signs the first write after 15 days. Entries that nobody writes for 30 days are archived and require restoration. History grows per publication. Limit publication frequency and plan storage funding before any sustained deployment.

The [managed installer](../scripts/oracle.mjs) reuses dedicated OS-backed signing identities. The [payment test](../scripts/testnet.mjs) uses a disposable payer. Its standalone demo mode also creates temporary owner and publisher keys. Both paths use the native XLM Stellar Asset Contract. Issued assets would require appropriate trustlines. RPC history can expire and Testnet can reset.

The publisher can report false inputs within bounds. A hash supports comparison with retained evidence. The registry cannot authenticate a website or verify real-world freight service. Any payer can choose a feed for their own signed order. This is a direct authorized transfer without custody, escrow or a decentralized quorum. These contracts have not been independently audited.
