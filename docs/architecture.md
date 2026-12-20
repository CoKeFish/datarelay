# Where things are

The [README](../README.md#architecture) has the diagram. This table says which folder does what.

| Folder | Responsibility |
|---|---|
| [crates/core](../crates/core/src/lib.rs) | The only copy of the publication limits and the payment rule. Pure Rust. |
| [contracts](../contracts/) | Storage, signatures, time and token transfers around that rule. |
| [crates/browser](../crates/browser/src/lib.rs) | WebAssembly exports of the same rule, for the estimate on the Payments page and the offline simulator. |
| [src/rule.ts](../src/rule.ts) | Turns a reading and its source into the integers, limits and hash stored on-chain. The browser and the scripts share it. |
| [src/testnet.ts](../src/testnet.ts) | Everything the browser sends to Stellar. |
| [src/useWorkspace.ts](../src/useWorkspace.ts) and [src/components](../src/components/) | State and screens. |
| [src/i18n.ts](../src/i18n.ts), [messages](../src/messages.json) and [formatters](../src/format.ts) | Language selection, translations, dates, amounts and activity labels. |
| [server/extract.ts](../server/extract.ts) | Reviewed parsers for the fixed publishers. |
| [src/recipe.ts](../src/recipe.ts) | The position of a number in a page, and how it is stored in the rule source. |
| [server/page.ts](../server/page.ts) and [server/public-fetch.ts](../server/public-fetch.ts) | Find the numbers of any page, and download it without reaching private networks. |
| [server/browser.ts](../server/browser.ts) and [server/gate.ts](../server/gate.ts) | The browser for pages drawn by scripts, and the only way out it has: HTTPS to public addresses. |
| [server/read.ts](../server/read.ts) and [server/render.ts](../server/render.ts) | Read an origin by download or by asking the browser, which runs apart from the site. |
| [server/author.ts](../server/author.ts) | Optional agent that chooses a number from a description. |
| [server/schedule.ts](../server/schedule.ts) and [src/rule.ts](../src/rule.ts) | Track skipped checks locally and decide when a change or periodic confirmation needs publication. |
| [server/service.ts](../server/service.ts) and [server/handler.ts](../server/handler.ts) | The publishing service, its guard and its HTTP API. |
| [src/deposit.ts](../src/deposit.ts), [server/deposit.ts](../server/deposit.ts) and [src/pay.ts](../src/pay.ts) | A deposit that pays for the updates of an oracle: what it costs and its parts, what the service does with it, and what the payer's browser signs. |
| [server/escrow.ts](../server/escrow.ts) and [server/reflector.ts](../server/reflector.ts) | The Trustless Work escrow that holds a deposit, and the price of XLM from Reflector. |
| [scripts](../scripts/) | Install, publish, verify and test a project from a template. |
| [deploy](../deploy/) | The two containers of a machine of your own: the site and the browser. |
