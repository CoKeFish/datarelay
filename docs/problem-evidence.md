# Which fuel rate should a contract use?

A carrier can publish next week's rate before this week ends. A contract that always uses the newest number can then pay the wrong amount, even when the publisher copied the page correctly.

## One page, two different decisions

On December 17, 2026, DataRelay recorded two rates from [Old Dominion's fuel surcharge page](https://www.odfl.com/us/en/resources/fuel-surcharge.html). The live page changes. The [saved record](../contracts/deployments/settlement.json) preserves both excerpts and their observation time.

| Shipment | Effective dates in 2026 | Published rate | Example surcharge on 1,000 XLM |
|---|---|---:|---:|
| Container, ODFL 705 tariff only | Dec 16–22 | 62.30% | 623.00 XLM |
| Less-than-truckload (LTL) | Dec 23–29 | 40.82% | 408.20 XLM |

Only the first row fits a December 17 container shipment under ODFL 705. The **214.80 XLM** difference illustrates the effect of picking the other row. The calculation assumes a common base and excludes route adjustments. We have no report of a customer losing this amount.

## How freight software handles the problem

| Public code change | What the team had to account for |
|---|---|
| [OilPriceAPI SDK](https://github.com/OilpriceAPI/oilpriceapi-node/pull/116) | Its [test fixture for the same Old Dominion page](https://github.com/OilpriceAPI/oilpriceapi-node/blob/d21fa90c5fe22228413703a64f01595881f2b056/tests/fixtures/fuel-surcharge/ltl-latest-odfl.json) separates the September 8 retrieval from the September 9 effective date. |
| [DT1 Logistics](https://github.com/DT1logistics/dt1-tms/pull/29) | Its [tests](https://github.com/DT1logistics/dt1-tms/blob/b805767095c3e62b747aa9c7fce4b5b1913f7e1d/test/fuel-surcharge.test.js) assign Sunday, October 25 to the week of October 19 and Monday, October 26 to the new week. |
| Smart Quote | Four merged changes updated fallback rates and chart history for UPS, DHL and FedEx for the weeks of [Nov 16](https://github.com/goodmangls/smart-quote/pull/146), [Nov 23](https://github.com/goodmangls/smart-quote/pull/151), [Nov 30](https://github.com/goodmangls/smart-quote/pull/152) and [Dec 7](https://github.com/goodmangls/smart-quote/pull/156), 2026. |
| [Parcel Pigeon](https://github.com/wmaready/parcel-pigeon/pull/360) | The maintainer reported stale UPS international rates and a moved DHL table. The patch updated the readers and added warnings for missing data. |

## Getting readings into Soroban

[Refract reported](https://github.com/Refract-Protocol/refract-backend/issues/35) that users could see readings through its backend while the claims contract lacked them. The [merged fix](https://github.com/Refract-Protocol/refract-backend/pull/138) scheduled on-chain updates and skipped degraded fallback readings. [ShelterFlex added oracle reads](https://github.com/Shelterflex/monorepo/pull/1495) and [separately requested scheduled NGN/USDC writes](https://github.com/Shelterflex/monorepo/issues/1969) with freshness and deviation checks.

Other projects show where a single number falls short. [FantasyXI requested](https://github.com/Stanley471/FantasyXI/issues/168) and [implemented](https://github.com/Stanley471/FantasyXI/pull/201) signed gameweek results. [Trustless Work explored conditional escrow](https://github.com/Trustless-Work/trustlesswork-spikes/issues/55) with a [mock oracle](https://github.com/Trustless-Work/trustlesswork-spikes/pull/64). [SafiGuard](https://github.com/Tetech-Labs/safiguard-backend/issues/1) and [RainSure](https://github.com/CoolFutures/rainsure-backend/issues/18) requested weather feeds. These last two issues document requirements only.

## Reproduce the date check

The [registry](../contracts/registry/src/lib.rs#L423-L446) checks that the feed is active and fresh before looking up the period that covers the service date. The [freight contract](../contracts/freight/src/lib.rs#L113-L165) checks the shipment category and requires the order to reference the matching reading.

Run the [freight contract test](../contracts/freight/tests/settlement.rs#L545-L580) from the repository root.

```sh
cargo test --locked --manifest-path contracts/Cargo.toml --test settlement an_order_uses_the_rate_of_its_service_day -- --exact
```

The test holds the category fixed and publishes a synthetic next-week rate of 63.00%. The old week still pays 623 units, the new week pays 630 and an order citing the previous reading for the new week fails. A date beyond both weeks returns no reading.

Separately, the [Testnet payment and rejected retry](../README.md#proof-on-testnet) show a transfer of 623 test XLM and a failed duplicate. The payment uses oracle 208, like **Payments** ([record](../contracts/deployments/payment.json)). `npm run testnet:verify` checks the first recorded run, of December 17, 2026, while the network retains it. The saved wrong-category and out-of-period checks were simulations.

DataRelay publishes to its own registry. A contract expecting another oracle interface would need an adapter. If a page changes and a rule stops matching, the [publisher](../server/service.ts) skips the update. An operator still needs to repair the rule. The [trust limits](limits.md) explain why a stored excerpt alone cannot authenticate a website.

## Scope of the review

On December 20, 2026, we reviewed public GitHub issues and changes in ten repositories selected for freight pricing or Soroban data delivery. We counted each repository once. These examples document specific engineering problems. The sample cannot measure market size, DataRelay adoption or willingness to pay.
