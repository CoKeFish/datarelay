# How a page is read

What DataRelay does with an address, from finding its numbers to keeping one updated. The [README](../README.md) has the short version.

**Finding the number**

- The address must be public HTTPS, with no login, port or credentials. The server never connects to a private network and reads at most 3 MB of a page, without its pictures: listing the numbers of a page takes memory in proportion to its weight, and with the memory of the published server the longest articles of an encyclopedia fit and 4 MB do not. A site may send the reader on through addresses of its own, up to three times, but never to a private one.
- A number is found again by where it is, never by its value: a table cell by caption, row label and column, a number in text by the words around it, and a JSON field by its path. Listing and reading share [one code path](../server/page.ts).
- In a JSON list, a row is found by one of its own values, such as `[code=XLM]`, and not by its position. The list can change order or length and the recipe still reads the same row. An XML feed is read the same way: the attributes and the children of an element are its fields, and a tag that repeats is a list of rows, so a rate in the feed of a central bank is found by its currency. If that name disappears or repeats, the reading is withheld.
- A row of a ranking starts with its place, which changes. Such a row is found by the cell after it, so "India" is still India when it moves from first to second. Rules published before that keep reading their row by place. A row with no name at all is found by place too, and its label adds the year it shows, as in "Row 1 (2026)".
- The name of a number comes from its source: the heading of its column, the label of its box on the page, or the field of its record that names it, as in `{"nombre": "Euro", "unidad_medida": "Pesos"}`. The unit comes from there too. "Pesos" becomes CLP, COP, ARS, MXN or UYU by the country of the address, and stays "Pesos" otherwise. Both are suggestions that the review lets you change.
- Some units are not written next to the number. "Price (EUR)" gives its unit to the whole column. In a list of currencies that are bought and sold, a site of Türkiye, Brazil, Peru or one of the countries with pesos counts in its own money, so a dollar at the central bank of Türkiye is in TRY. The European Central Bank counts how much of each currency one euro buys, so its yen are in JPY. When no rule finds the unit, the review asks for it in sight. It can stay empty, because some numbers have none, and the registry then says `unitless`.
- Each page writes numbers its own way. The recipe keeps the decimal mark of the page, taken from its declared language, so `89.900` on a page in Spanish is 89,900. **Divide the number by** turns cents into units, and the review shows the number of the page next to the one the oracle will publish. Numbers need at most six decimal places.
- [Five presets](../src/sources.ts) with reviewed parsers also carry the dates a freight rate applies to.
- An API that asks for a key is read with a key that the server keeps, when its operator set one for that host and path. The picker says so. The recipe holds the address and never the key, so another server needs its own key to repeat the reading. [Hosting DataRelay](hosting.md#apis-that-ask-for-a-key) has the setting.
- **Suggest data** shows what the agent finds relevant on the page: up to eight numbers with their name and unit, and the tables worth publishing whole. Every other number and table stays one click away. If the agent does not answer within 8 seconds, or the server has none, fixed rules choose instead.
- The rules give the same suggestions for the same page every time. Numbers that share a column of a table, or a field of every row of a JSON list, are shown together as one table with its rows. Among the rest, a number is suggested when it stands out: it carries a unit, or its name says it is a price, a rate or a total. Dates, identifiers and loose numbers in the text are left out. There is no fixed count: a page can give one suggestion, eight or none. Two things decide the order, and neither adds a suggestion: a price that the page shows in a box of its own comes before a figure that a sentence mentions, and a number beside the words of the title of the page comes before one about something else. A "$" is the peso of the country of the site, as on an address that ends in `.com.co`. On any other page that does not say which currency it means, it counts as money and the number keeps no unit.
- When the number you want is not suggested, the search looks through the names, the units and the words around every number found, and **Not here? See all numbers** lists every one in the order of the page, with where it is. Suggestions only order the list: values and positions come from the page.
- On a Steam store page, each edition gives its current price and, during a sale, its original price and its discount. A price is accepted only when the amount in the data of the page agrees with the amount on screen. It is found again by the package ID and the currency, so a sale, another display language or a new order of editions does not move it. A missing or ambiguous offer withholds the reading.
- A date beside a value changes every day, so it is never part of the recipe: in "UF (20 de diciembre de 2026) $41.590,13" the value is found by "UF". The [dates](../server/dates.ts) are recognized in English, Spanish, Portuguese and the language that the page declares. The numbers of a date are not offered, and a year alone is not shown to the agent as something that matters.
- **Explore** shows the name that the agent gave, in the languages it was asked in. Without one, it shows the words of the page. A name that you type stays in your browser, because anyone could write one for everybody.
- On a server with an agent, the agent writes the recipe of every number you choose: its name, its unit and its scale. The review says so, and you can change all three. If you describe what you want instead, with **What do you want to track?** or **Ask AI**, it also picks the number. It gets the host, an excerpt of the page and the numbers found, up to 200 of them when it has to pick. It can only point at one of those and never supplies a value. When it does not answer, the names and units found by the rules stay. It works only while a recipe is written: every later reading follows the recipe without it. What it finds on a page is remembered for six hours, for everyone who opens it. [Hosting DataRelay](hosting.md#the-agent) has the settings.

**Pages drawn by scripts**

- A page that draws its numbers with scripts gives none to a download. On a server with a browser, DataRelay then opens it in headless Chromium and lists what the scripts drew. It does the same when a download finds only strays, such as the year in a footer, and when a site sends the reader round in circles for a cookie that only a browser keeps. The recipe records it as `via=browser`, so every refresh opens the page the same way.
- **Data this page loads** lists the JSON addresses that the page requested while it opened. A table that shows a few rows at a time gets all of them from one of these addresses, so reading the address gives every row and needs no browser afterwards.
- The browser says it is headless Chromium and does not try to pass as a person. A site that refuses automated readers stays unread.

**Keeping it updated**

- **Check every** sets the interval between source checks, from 5 minutes to 24 hours. See [scheduling](hosting.md#publish-the-site) for hosting limits.
- **Reject a change above** defaults to 25% of the absolute first value. The service compares each change with that fixed amount, rounded down to six decimal places. For example, 25% of 0.000001 rounds down to zero. Review warns that only identical readings can pass. Increase the percentage if possible, or explicitly select **No limit** to allow any change within the supported range.
- A reading that fails says why: **Page changed**, **Site blocked**, **No answer** or **Sources disagree**. When the page changed, **Find the number again** starts a new recipe for the same address.

## Publication schedule

The first reading goes on Stellar at creation. Each valid check compares the exact integer stored by the contract, the rule version and the effective dates with the latest valid observation. Any change triggers publication, subject to the contract limits. A new service week therefore counts even when the price stays flat. A change in the surrounding web page alone does not count.

For a stable value, the first successful check at or after the confirmation interval publishes a heartbeat. A change resets this timer. An unavailable or rejected reading cannot renew the timestamp. Once the last publication expires, consumers receive no current value until a fresh reading succeeds.

| Check interval | Confirm if unchanged | Expire after last publication |
|---|---|---|
| 5 minutes | 1 hour | 70 minutes |
| 15 minutes | 1 hour | 90 minutes |
| 1 hour | 2 hours | 3 hours |
| 6 hours | 12 hours | 18 hours |
| 24 hours | 48 hours | 72 hours |

Previously installed 5- and 15-minute rules retain their on-chain expiry of 15 and 45 minutes. Their confirmations are due after 10 and 30 minutes respectively. New fast rules use distinct expiry values and therefore get distinct registry IDs. The registry needs no migration.

A deposit buys a number of future publications. Each accepted change or heartbeat advances the registry sequence by one. So does a visitor who asks for a public oracle that already exists: it gets the reading of that moment, at most one a minute. Skipped checks and failed reads leave the balance of publications intact. The payer still approves each completed part. For example, 12 credits cover 12 hours of hourly confirmations if the price stays flat, or one hour if the price changes at every five-minute check.

## What updates cost

The network sets the fee of each publication, and it varies with demand: 0.093 test XLM on December 18, 2026, 0.112 early on December 20 and 0.124 that evening. Review shows the estimated cost of 30 days if every check publishes. The server averages the cost per reading across its last 20 confirmed batches within 24 hours. Without recent data it uses a [configurable estimate](hosting.md#deposits-that-pay-for-updates) of 0.112 test XLM per reading.

An optional deposit in test USDC helps pay for publications. Reflector supplies the XLM price. Trustless Work holds the funds in escrow, split into up to four parts rounded up to whole cents. The payer approves each delivery and can reclaim undelivered parts. Existing deposits keep their agreed amounts.

Several people can have a deposit on the same oracle, so one that nobody finishes stops nobody. Each deposit covers the next readings from the moment it is opened. When two cover the same reading, the first part approved pays for it. The service does not collect the other, which shows **Paid by another deposit** and can be taken back.

## Alternative sources

The builder recognizes Weather.com and supported Flashscore domains before inspection. When another page fails, a request mentioning temperature or football can also trigger the corresponding suggestion. The choice uses a small catalog of providers. It does not infer that two sites report the same figure. The user chooses the place or match and reviews the replacement before creating a rule. The replacement URL goes into the recipe. The original address stays out of the rule.

### Popular pages

The [catalog](../src/popular.ts) recognizes specific public URLs, including the examples below. It builds a fresh API address from a supported symbol, pair or resource name. Unrecognized URLs go through ordinary inspection. Choose **Inspect original page** to try that path on a recognized URL.

| Paste a page from | Suggested reading | Provider |
|---|---|---|
| CoinGecko, Coinbase, CoinMarketCap | Spot price for a recognized asset, quoted in USD by default | [Coinbase](https://docs.cdp.coinbase.com/coinbase-business/track-apis/prices) |
| Binance, TradingView, Yahoo Finance, Google Finance | Supported crypto pair or currency pair, keeping the quote currency | Coinbase for spot prices or [Frankfurter](https://frankfurter.dev/) for daily FX rates |
| Wise, XE, Investing.com, MarketWatch | Daily exchange rate per unit of the base currency | Frankfurter |
| Dolar-Colombia or a supported USD/COP pair | Latest published TRM, ordered by start date, or the daily reference rate | [Colombian open data](https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1) or Frankfurter |
| Dolarito, DolarHoy | Buy or sell price in ARS for blue, official or MEP dollars | [DolarAPI](https://dolarapi.com/docs/argentina/operations/get-dolares) |
| DefiLlama protocol or chain | Fees in USD over 24 hours or seven days | [DefiLlama](https://defillama.com/docs/api) |
| mempool.space | Recommended Bitcoin fee rates in sat/vB | [mempool.space](https://mempool.space/docs/api/rest) |
| GitHub repository | Stars, forks, or open issues including pull requests | [GitHub](https://docs.github.com/en/rest/repos/repos#get-a-repository) |
| npm package | Downloads over the last available day, seven days or 30 days | [npm](https://github.com/npm/registry/blob/main/docs/download-counts.md) |
| Hugging Face model | Downloads over 30 days or likes | [Hugging Face](https://huggingface.co/docs/hub/api) |

These readings use one source each. A spot quote can vary across exchanges. The latest published TRM can apply to a future day. Refreshing a daily rate every hour can return the same value. Check the provider and metric before accepting. The recipe keeps the chosen API address and JSON field for later readings. Missing fields, unsupported precision and provider limits can prevent a reading. A failure never switches providers.

### Temperature

[Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) uses GeoNames to resolve a city. Check the country and region when multiple cities have the same name. An opaque location ID needs a city. The location coordinates, rounded to four decimal places, are public in the approved URL.

With the checkbox selected, the recipe includes `check=met-no-3c-v1`. Only a fixed [Open-Meteo forecast](https://open-meteo.com/en/docs) query for current temperature at two metres in Celsius can carry that flag. The reader derives the [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation) address from the same coordinates. Each worker caches the hourly estimates for three hours. It compares the closest estimate to the time Open-Meteo reports. A gap over 30 minutes, a difference over 3 °C, missing data or unexpected units withholds the reading. These thresholds are project choices. Weather models may share inputs, so agreement is a consistency check.

The server keeps the Open-Meteo value and hashes evidence containing both values and UTC timestamps. Soroban commits to the rule and checks the publisher and numeric limits. It cannot fetch the forecasts itself. A recipe without the check keeps the original single-source behavior.

Weather data and location names are attributed to Open-Meteo, MET Norway and GeoNames under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Review [Open-Meteo usage terms](https://open-meteo.com/en/terms) and [MET Norway's API terms](https://api.met.no/doc/TermsOfService) before scaling the demo.

### Football

The builder lists recent completed matches from [OpenLigaDB](https://www.openligadb.de/lizenz) under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). When the current round has no completed results, it tries the preceding round of the same season. A selection binds the match ID, the result with type ID 2 and the home or away score. Reordering the rows cannot replace a full-time result with a half-time result. This option does not provide in-play scores.
