# Where things are

The diagram shows how the parts talk to each other. The table says which folder does what.

```mermaid
flowchart LR
    P[Any public page or JSON] --> RD["Guarded reader<br>numbers by position"]
    P -->|Drawn by scripts| BR["Headless Chromium<br>own container, behind a gate"]
    BR --> RD
    RD --> W["Workspace in the browser<br>React and Rust rules in WebAssembly"]
    AG[Optional agent] -.->|Writes the recipe| W
    W -->|Asks for an oracle| S["Publishing service<br>own key, wakes every 5 minutes"]
    PK[Passkey wallet] -.->|Signs as owner| S
    RD --> S
    S -->|Registers and publishes| R[Oracle Registry]
    R -->|Versioned reading| H["Freight Consumer<br>an example"]
    W -->|Test account pays the example order| H
    H -->|Authorized surcharge| T[Stellar Asset Contract]
    PY[Payer] -->|Deposits test USDC and approves each part| E["Trustless Work escrow<br>paid in parts"]
    S -->|Says when a part is delivered| E
    E -->|Pays the approved part| S
    RF[Reflector] -.->|Price of XLM| S
```

Not drawn: the presets with [reviewed parsers](../server/extract.ts) and the [backup schedule](../.github/workflows/update-oracles.yml) that wakes the service.

| Folder | Responsibility |
|---|---|
| [crates/core](../crates/core/src/lib.rs) | The only copy of the publication limits and the payment rule. Pure Rust. |
| [contracts](../contracts/) | Storage, signatures, time and token transfers around that rule. |
| [contracts/reader](../contracts/reader/src/lib.rs) | The least a contract needs to read an oracle: the value in force, refused when missing, expired or under another rule. An example for other teams, [deployed on Testnet](../contracts/deployments/reader.json). |
| [crates/browser](../crates/browser/src/lib.rs) | WebAssembly exports of the same rule, for the estimate on the Payments page and the offline simulator. |
| [src/rule.ts](../src/rule.ts) | Turns a reading and its source into the integers, limits and hash stored on-chain. The browser and the scripts share it. |
| [src/same-program.ts](../src/same-program.ts) | Tells whether two builds of a contract are the same program, for the verification of a build made in another folder. |
| [src/testnet.ts](../src/testnet.ts) | Everything the browser sends to Stellar. |
| [src/useWorkspace.ts](../src/useWorkspace.ts) and [src/components](../src/components/) | State and screens. |
| [src/i18n.ts](../src/i18n.ts), [messages](../src/messages.json) and [formatters](../src/format.ts) | Language selection, translations, dates, amounts and activity labels. |
| [server/extract.ts](../server/extract.ts) | Reviewed parsers for the fixed publishers. |
| [src/recipe.ts](../src/recipe.ts) | The position of a number in a page, and how it is stored in the rule source. |
| [server/page.ts](../server/page.ts) and [server/public-fetch.ts](../server/public-fetch.ts) | Find the numbers of any page, and download it without reaching private networks. |
| [server/browser.ts](../server/browser.ts) and [server/gate.ts](../server/gate.ts) | The browser for pages drawn by scripts, and the only way out it has: HTTPS to public addresses. |
| [server/read.ts](../server/read.ts) and [server/render.ts](../server/render.ts) | Read an origin by download or by asking the browser, which runs apart from the site. |
| [server/author.ts](../server/author.ts) | Questions to the agent: what matters on a page, the recipe of each chosen number, or the number that a description means. |
| [server/models.ts](../server/models.ts) | Who answers them, in order. |
| [server/advice.ts](../server/advice.ts) | Their limits, and the memory of the answers. |
| [server/agent.ts](../server/agent.ts) | The agent in its own container, with no tools and no key. |
| [server/schedule.ts](../server/schedule.ts) and [src/rule.ts](../src/rule.ts) | Track skipped checks locally and decide when a change or periodic confirmation needs publication. |
| [server/service.ts](../server/service.ts) and [server/handler.ts](../server/handler.ts) | The publishing service, its guard and its HTTP API. |
| [server/fees.ts](../server/fees.ts) and [server/names.ts](../server/names.ts) | Estimate costs from confirmed publications and save table headings across standalone server restarts. |
| [src/deposit.ts](../src/deposit.ts), [server/deposit.ts](../server/deposit.ts) and [src/pay.ts](../src/pay.ts) | A deposit that pays for the updates of an oracle: what it costs and its parts, what the service does with it, and what the payer's browser signs. |
| [server/escrow.ts](../server/escrow.ts) and [server/reflector.ts](../server/reflector.ts) | The Trustless Work escrow that holds a deposit, and the price of XLM from Reflector. |
| [scripts](../scripts/) | Install, publish, verify and test a project from a template. |
| [deploy](../deploy/) | The two containers of a machine of your own: the site and the browser. |

The [product brief](../PRODUCT.md), the [design system](../DESIGN.md) and the [brand assets](../BRAND.md) cover how DataRelay looks and speaks.
