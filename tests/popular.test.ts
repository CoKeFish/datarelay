import assert from 'node:assert/strict'
import test from 'node:test'
import { parseWanted } from '../server/create'
import { pick } from '../server/page'
import { providerAddress } from '../src/alternatives'
import { popularFor } from '../src/popular'
import { encodeSource, publicUrl } from '../src/recipe'

function menu(input: string) {
  const catalog = popularFor(new URL(publicUrl(providerAddress(input))))
  assert.ok(catalog, input)
  for (const { web } of catalog.metrics) {
    const items = [{ source: encodeSource(web), unit: web.unit }]
    assert.deepEqual(parseWanted({ items, minutes: 60 }).origins, [{ key: 'web', web }])
  }
  return catalog
}

test('a supported asset offers the spot quote on Coinbase with its own unit', () => {
  for (const [page, symbol] of [
    ['www.coingecko.com/es/monedas/bitcoin?ref=discard', 'BTC-USD'],
    ['coinmarketcap.com/currencies/ethereum/', 'ETH-USD'],
    ['coingecko.com/en/coins/bitcoin?currency=eur', 'BTC-EUR'],
    ['coinbase.com/price/stellar', 'XLM-USD'],
    ['finance.yahoo.com/quote/SOL-USD/', 'SOL-USD'],
    ['es.tradingview.com/symbols/LINKUSDT/', 'LINK-USDT'],
    ['binance.com/en/trade/BTC_USDT', 'BTC-USDT'],
    ['api.binance.com/api/v3/ticker/price?symbol=BTCUSDT', 'BTC-USDT'],
  ]) {
    const [{ provider, web }] = menu(page).metrics
    assert.equal(provider, 'Coinbase')
    assert.equal(web.url, 'https://api.coinbase.com/v2/prices/' + symbol + '/spot')
    assert.equal(web.unit, symbol.split('-')[1])
    assert.equal(pick('{"data":{"amount":"1.053218"}}', 'application/json', web).value, 1.053218)
  }
})

test('daily rates retain the base and quote currency and keep the TRM separate', () => {
  for (const page of [
    'www.dolar-colombia.com',
    'google.com/finance/quote/USD-COP',
    'www.xe.com/currencyconverter/convert/?Amount=5&From=USD&To=COP',
    'wise.com/us/currency-converter/usd-to-cop-rate',
  ]) {
    const [trm, daily] = menu(page).metrics
    assert.equal(trm.provider, 'Datos.gov.co')
    assert.equal(new URL(trm.web.url).searchParams.get('$order'), 'vigenciadesde DESC')
    assert.equal(pick('[{"valor":"3456.21"}]', 'application/json', trm.web).value, 3456.21)
    assert.equal(daily.web.url, 'https://api.frankfurter.dev/v2/rate/USD/COP')
    assert.equal(daily.web.unit, 'COP')
  }
  for (const page of [
    'finance.yahoo.com/quote/EURUSD=X',
    'tradingview.com/symbols/EURUSD',
    'br.investing.com/currencies/eur-usd',
    'marketwatch.com/investing/currency/eurusd',
  ])
    assert.equal(menu(page).metrics[0].web.url, 'https://api.frankfurter.dev/v2/rate/EUR/USD')
})

test('a specific Argentine quote keeps the market and the chosen side', () => {
  const { metrics } = menu('dolarhoy.com/cotizaciondolarblue')
  assert.equal(metrics.length, 2)
  assert.deepEqual(
    metrics.map(({ web }) => pick('{"compra":1300,"venta":1400}', 'application/json', web).value),
    [1400, 1300],
  )
  assert.deepEqual(
    menu('www.dolarito.ar').metrics.map((m) => m.web.url.split('/').pop()),
    ['blue', 'blue', 'oficial', 'oficial', 'bolsa', 'bolsa'],
  )
})

test('developer metrics keep the exact project, period and field', () => {
  const [week, month, day] = menu('npmjs.com/package/@stellar/stellar-sdk').metrics
  assert.equal(
    week.web.url,
    'https://api.npmjs.org/downloads/point/last-week/@stellar%2Fstellar-sdk',
  )
  assert.match(month.web.url, /last-month/)
  assert.match(day.web.url, /last-day/)
  const github = menu('github.com/stellar/stellar-core?tab=readme').metrics
  assert.deepEqual(
    github.map(
      ({ web }) =>
        pick(
          '{"forks_count":1,"stargazers_count":2,"open_issues_count":3}',
          'application/json',
          web,
        ).value,
    ),
    [2, 1, 3],
  )
  const [downloads, likes] = menu('huggingface.co/openai/whisper-large-v3').metrics
  assert.equal(downloads.web.url, 'https://huggingface.co/api/models/openai/whisper-large-v3')
  assert.throws(() => pick('{"downloads":30}', 'application/json', likes.web))
})

test('network fee estimates and aggregate fees use different fields and units', () => {
  const fees = menu('mempool.space/es/').metrics
  assert.equal(fees[0].web.unit, 'sat/vB')
  assert.deepEqual(
    fees.map(
      ({ web }) =>
        pick('{"hourFee":7,"halfHourFee":9,"fastestFee":12}', 'application/json', web).value,
    ),
    [12, 9, 7],
  )
  for (const page of ['defillama.com/protocol/uniswap', 'defillama.com/chain/Stellar']) {
    const { metrics } = menu(page)
    assert.equal(metrics[0].web.unit, 'USD')
    assert.deepEqual(
      metrics.map(
        ({ web }) => pick('{"tvl":25,"total24h":20,"total7d":200}', 'application/json', web).value,
      ),
      [20, 200],
    )
  }
})

test('unknown assets, unrelated content and lookalike sites retain ordinary inspection', () => {
  for (const page of [
    'github.com.example.org/user/repo',
    'github.com/settings/profile',
    'github.com/user/repo/issues',
    'npmjs.com/package/%2Fbad',
    'huggingface.co/datasets/abc',
    'coingecko.com/en/coins/unknown',
    'coingecko.com/en/coins/constructor',
    'google.com/finance/quote/GOOG:NASDAQ',
    'finance.yahoo.com/quote/AAPL',
    'tradingview.com/symbols/UNKNOWNUSD/',
    'api.binance.com/api/v3/ticker/price?symbol=ETHBTC',
    'dolarhoy.com/noticias',
    'defillama.com/protocol/%2Ffoo',
    'www.xe.com/currencyconverter/convert/?From=USD&To=USD',
  ]) {
    assert.equal(popularFor(new URL('https://' + page)), undefined, page)
    assert.equal(providerAddress(page), page)
  }
  assert.throws(() => menu('github.com/owner/repo?api_key=private'))
})
