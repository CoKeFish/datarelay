# How a page is read

What DataRelay does with an address, from finding its numbers to keeping one updated. The [README](../README.md) has the short version.

**Finding the number**

- The address must be public HTTPS, with no login, port or credentials. The server never connects to a private network and reads at most 3 MB of a page, without its pictures: listing the numbers of a page takes memory in proportion to its weight, and with the memory of the published server the longest articles of an encyclopedia fit and 4 MB do not. A site may send the reader on through addresses of its own, up to three times, but never to a private one.
- A number is found again by where it is, never by its value: a table cell by caption, row label and column, a number in text by the words around it, and a JSON field by its path. Listing and reading share [one code path](../server/page.ts).
- In a JSON list, a row is found by one of its own values, such as `[code=XLM]`, and not by its position. The list can change order or length and the recipe still reads the same row. If that name disappears or repeats, the reading is withheld.
- Each page writes numbers its own way. The recipe keeps the decimal mark of the page, taken from its declared language, so `89.900` on a page in Spanish is 89,900. **Divide the number by** turns cents into units, and the review shows the number of the page next to the one the oracle will publish. Numbers need at most six decimal places.
- [Five presets](../src/sources.ts) with reviewed parsers also carry the dates a freight rate applies to.
- An API that asks for a key is read with a key that the server keeps, when its operator set one for that host and path. The picker says so. The recipe holds the address and never the key, so another server needs its own key to repeat the reading. [Hosting DataRelay](hosting.md#apis-that-ask-for-a-key) has the setting.
- **Suggest data** works by rules, with no model. Numbers that share a column of a table, or a field of every row of a JSON list, are shown together as one table with its rows. Among the rest, a number is suggested when it stands out: it carries a unit, or its name says it is a price, a rate or a total. Dates, identifiers and loose numbers in the text are left out. There is no fixed count: a page can give one suggestion, eight or none.
- When the number you want is not suggested, the search looks through the names, the units and the words around every number found, and **Not here? See all numbers** lists every one in the order of the page, with where it is. Suggestions only order the list: values and positions come from the page.
- On a Steam store page, each edition gives its current price and, during a sale, its original price and its discount. A price is accepted only when the amount in the data of the page agrees with the amount on screen. It is found again by the package ID and the currency, so a sale, another display language or a new order of editions does not move it. A missing or ambiguous offer withholds the reading.
- **Ask AI** is optional and appears on a server with an agent. It writes the recipe for the number that a sentence describes: which number, its scale, its unit and its name. The owner still reviews it. The agent is a command that reads a prompt on standard input (`DATARELAY_AUTHOR`) or a chat completions endpoint (`DATARELAY_AI_URL`, `DATARELAY_AI_MODEL` and, when needed, `DATARELAY_AI_KEY`). It gets the request, an excerpt of the page and up to 200 of the numbers found, and it can only point at one of them. It cannot supply the value. In our check on December 18, 2026, the Codex CLI answered "precio actual" on a Steam store page in 9 seconds with the current price in COP.

**Pages drawn by scripts**

- A page that draws its numbers with scripts gives none to a download. On a server with a browser, DataRelay then opens it in headless Chromium and lists what the scripts drew. It does the same when a download finds only strays, such as the year in a footer, and when a site sends the reader round in circles for a cookie that only a browser keeps. The recipe records it as `via=browser`, so every refresh opens the page the same way.
- **Data this page loads** lists the JSON addresses that the page requested while it opened. A table that shows a few rows at a time gets all of them from one of these addresses, so reading the address gives every row and needs no browser afterwards.
- The browser says it is headless Chromium and does not try to pass as a person. A site that refuses automated readers stays unread.

**Keeping it updated**

- **Refresh every** sets the interval from 5 minutes to 24 hours. The service checks which readings are due when it wakes. A reading stays valid for three intervals. See [scheduling](hosting.md#publish-the-site) for hosting limits.
- **Reject a change above** is 25% of the first value unless the owner chooses otherwise. A new reading that differs from the previous one by more than that is not published, which guards against a broken page. A price that goes on sale needs **No limit**.
- A reading that fails says why: **Page changed**, **Site blocked** or **No answer**. When the page changed, **Find the number again** starts a new recipe for the same address.
