# DataRelay

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Stellar builders need a number from a web page or public API that their contract cannot read directly. They want to choose the field, check what was extracted and let a contract use it without setting up a scraper or running a server.

The first audience is the Build Your Bridge hackathon jury. A judge should be able to reproduce the example, inspect a recorded transaction and explain why a contract accepted one order and rejected another.

## Product Purpose

Create an oracle without code and show what changes when a smart contract can use a web reading. The demonstration follows a freight surcharge from a carrier’s page to a payment on Stellar Testnet.

A successful demo answers three questions.

- Where did the number come from?
- Which checks make it applicable to this order?
- What happened on Stellar, and what can I verify myself?

## Positioning

A price feed alone cannot tell a contract which of two percentages on the same page belongs to a particular shipment. DataRelay ties a reading to its source, field, unit, observation time and supporting evidence. A freight consumer also checks the shipment category and the period that covers the service date.

The registry can serve other applications. The freight contract is one independent consumer. The weather deployment reuses the registry without the payment logic.

## Operating Context

| Task | Where to start | Outcome |
| --- | --- | --- |
| Review the example | How it works | Trace the container rate through to the recorded Testnet receipt. |
| Create an oracle | Create oracle or Launch app | Choose a preset or a public HTML or JSON address, review the readings and interval, then create and publish the selected data to Stellar Testnet, optionally grouped under one ID. |
| Inspect a reading | Oracles | Review evidence, freshness, units and publication state. Verify the transaction or retry a pending publication. |
| Test a decision | Payments | Try a wrong category, an expired rate, a valid order and a duplicate. Inspect the contract response and the transaction for a successful payment. |
| Verify delivery | Testnet proof | Inspect recorded contract IDs and transactions, or open Templates to inspect the deployments. |

## Capabilities and Constraints

| Source | Who checks it | When it updates |
| --- | --- | --- |
| Offline HTML sample | Browser | Replays an example locally. Samples cannot be published. |
| Reviewed source | Browser and configured publishing service | Once registered with the service, the service reads the source independently and can keep publishing after the browser closes. Without a service publisher the browser handles updates. |
| Custom public HTML or JSON | DataRelay server | The server reads the chosen location on the page. The publishing service can keep managed oracles updated after the browser closes. |

- Presets use [reviewed extraction rules](server/extract.ts). The [page reader](server/page.ts) can locate numbers in public HTML or JSON responses, through [a browser](server/browser.ts) when scripts draw the page. It cannot log in, and it does not pass as a person on sites that refuse automated readers. An optional agent suggests fields on configured servers.
- The [service schedule](.github/workflows/update-oracles.yml) requests checks twice an hour. Execution can be late. A requested interval is not a delivery guarantee.
- A failed refresh retains the previous reading and exposes the error. The contract also checks authorization, limits and freshness. A designated publisher attests to the observation. An evidence hash identifies the retained text but cannot establish that the source was accurate.
- Browser state includes local history and a disposable Testnet account. Never use real funds or paste API credentials. Published source metadata is public.
- The website uses live readings and test XLM. Creation requires registration and a confirmed publication. Only the offline HTML walkthrough uses simulated USDC.
- The standalone HTML supports a sample walkthrough offline. Publisher reads and Testnet operations require a connection.

## Brand Commitments

Use the name **DataRelay** and the English line **Web data, delivered.** Keep the courier and postal identity recognizable. The interface supports English, Spanish and Brazilian Portuguese. Follow the browser's preferred supported language on first visit, default to English and remember explicit choices locally. Format numbers and dates for the selected language. Preserve user-defined names, source evidence, JSON paths, contract identifiers and units. Explain the action in everyday language before introducing implementation details.

## Evidence on Hand

The [recorded settlement](contracts/deployments/settlement.json) applies the ODFL 705 container rate of 62.30% to a base of 1,000 test XLM. The recipient received 623 test XLM. A duplicate order did not increase the recipient’s balance. These figures describe a recorded run, not a current rate.

The [source catalog](src/sources.ts), [browser and contract rule](crates/core/src/lib.rs), [registry](contracts/registry/src/lib.rs) and [freight consumer](contracts/freight/src/lib.rs) are the references for implementation claims. See the [runbook](README.md) for setup, test commands and deployment details.

## Product Principles

1. Show enough source context to distinguish similar fields on the same page.
2. Let users review a value before publication and inspect failures afterward.
3. Give a rejected order as clear an explanation as a successful one.
4. Keep the demonstration reproducible when a publisher is offline.
