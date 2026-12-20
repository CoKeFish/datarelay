import type { Message } from './i18n'
import type { WebField } from './recipe'

export type Metric = { provider: string; label: Message; web: WebField }
export type Catalog = { subject: string; metrics: Metric[] }

function metric(provider: string, label: Message, url: string, field: string, unit = ''): Metric {
  return {
    provider,
    label,
    web: { url, locator: { kind: 'json', path: field.split('.') }, decimal: '.', divide: 1, unit },
  }
}

const coins = new Map(
  Object.entries({
    bitcoin: 'BTC',
    ethereum: 'ETH',
    solana: 'SOL',
    stellar: 'XLM',
    ripple: 'XRP',
    xrp: 'XRP',
    chainlink: 'LINK',
    litecoin: 'LTC',
    dogecoin: 'DOGE',
    cardano: 'ADA',
    polkadot: 'DOT',
    'avalanche-2': 'AVAX',
    avalanche: 'AVAX',
    'bitcoin-cash': 'BCH',
    uniswap: 'UNI',
    aave: 'AAVE',
    tether: 'USDT',
    'usd-coin': 'USDC',
    usdc: 'USDC',
  }),
)
const assets = new Set(coins.values())
const currencies = new Set(
  'USD EUR GBP CAD AUD JPY BRL COP MXN CLP ARS PEN CHF CNY INR NZD TRY UYU'.split(' '),
)

function pair(base: string, quote: string): Catalog | undefined {
  if (base === quote) return
  const subject = base + ' / ' + quote
  if (assets.has(base) && ['USD', 'EUR', 'GBP', 'USDT', 'USDC'].includes(quote))
    return {
      subject,
      metrics: [
        metric(
          'Coinbase',
          'Spot price',
          'https://api.coinbase.com/v2/prices/' + base + '-' + quote + '/spot',
          'data.amount',
          quote,
        ),
      ],
    }
  if (!currencies.has(base) || !currencies.has(quote)) return
  const metrics = [
    metric(
      'Frankfurter',
      'Daily reference rate',
      'https://api.frankfurter.dev/v2/rate/' + base + '/' + quote,
      'rate',
      quote,
    ),
  ]
  if (base === 'USD' && quote === 'COP')
    metrics.unshift(
      metric(
        'Datos.gov.co',
        'Latest published TRM',
        'https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1',
        '0.valor',
        'COP',
      ),
    )
  return { subject, metrics }
}

function quoteFor(host: string, path: string, query: URLSearchParams) {
  const coin =
    host === 'coingecko.com'
      ? path.match(/^\/(?:[a-z-]{2,5}\/)?(?:coins|monedas|moedas)\/([\w-]+)$/i)
      : host === 'coinmarketcap.com'
        ? path.match(/^\/(?:[a-z]{2}\/)?currencies\/([\w-]+)$/i)
        : host === 'coinbase.com'
          ? path.match(/^\/(?:[a-z-]{2,5}\/)?price\/([\w-]+)$/i)
          : null
  if (coin) {
    const currency = query.get('currency') ?? query.get('vs_currency') ?? 'USD'
    return pair(coins.get(coin[1].toLowerCase()) ?? '', currency.toUpperCase())
  }
  if (host === 'xe.com' && path === '/currencyconverter/convert')
    return pair((query.get('From') ?? '').toUpperCase(), (query.get('To') ?? '').toUpperCase())
  let parts
  switch (host) {
    case 'google.com':
    case 'google.com.br':
    case 'google.com.co':
      parts = path.match(/^\/finance\/quote\/([a-z]{3,4})-([a-z]{3,4})$/i)
      break
    case 'finance.yahoo.com':
      parts =
        path.match(/^\/quote\/([a-z]{3,4})-([a-z]{3,4})$/i) ??
        path.match(/^\/quote\/([a-z]{3})([a-z]{3})=X$/i)
      break
    case 'wise.com':
      parts = path.match(/^\/(?:[a-z-]+\/)?currency-converter\/([a-z]{3})-to-([a-z]{3})-rate$/i)
      break
    case 'investing.com':
    case 'es.investing.com':
    case 'br.investing.com':
      parts = path.match(/^\/currencies\/([a-z]{3})-([a-z]{3})$/i)
      break
    case 'marketwatch.com':
      parts = path.match(/^\/investing\/currency\/([a-z]{3})([a-z]{3})$/i)
      break
    case 'tradingview.com':
    case 'es.tradingview.com':
    case 'br.tradingview.com':
      parts = path.match(/^\/symbols\/([a-z]{3,4}?)(USDT|USDC|[a-z]{3})$/i)
      break
    case 'binance.com':
      parts = path.match(/^\/(?:[a-z-]+\/)?trade\/([a-z]{3,4})_([a-z]{3,4})$/i)
      break
    case 'api.binance.com':
      if (path === '/api/v3/ticker/price')
        parts = query.get('symbol')?.match(/^([a-z]{3,4}?)(USDT|USDC|USD|EUR|GBP)$/i)
  }
  if (parts) return pair(parts[1].toUpperCase(), parts[2].toUpperCase())
}

function argentina(path: string): Catalog | undefined {
  const prices: [string, Message, Message][] = [
    ['blue', 'Blue · sell', 'Blue · buy'],
    ['oficial', 'Official · sell', 'Official · buy'],
    ['bolsa', 'MEP · sell', 'MEP · buy'],
  ]
  const markets = path ? prices.filter(([name]) => path === '/cotizaciondolar' + name) : prices
  if (!markets.length) return
  return {
    subject: 'USD / ARS',
    metrics: markets.flatMap(([name, sell, buy]) => {
      const url = 'https://dolarapi.com/v1/dolares/' + name
      return [
        metric('DolarAPI', sell, url, 'venta', 'ARS'),
        metric('DolarAPI', buy, url, 'compra', 'ARS'),
      ]
    }),
  }
}

/** Construct a fresh public API URL from a recognized resource. Never forward the page's query. */
export function popularFor(url: URL): Catalog | undefined {
  const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '')
  const path = url.pathname.replace(/\/$/, '')
  if (host === 'dolar-colombia.com' && !path) return pair('USD', 'COP')
  if (host === 'dolarito.ar' || host === 'dolarhoy.com') return argentina(path)
  if (host === 'mempool.space' && /^($|\/[a-z]{2})$/.test(path)) {
    const fees = 'https://mempool.space/api/v1/fees/recommended'
    return {
      subject: 'Bitcoin',
      metrics: [
        metric('mempool.space', 'Priority fee', fees, 'fastestFee', 'sat/vB'),
        metric('mempool.space', 'Fee for 30 min', fees, 'halfHourFee', 'sat/vB'),
        metric('mempool.space', 'Fee for 1 hour', fees, 'hourFee', 'sat/vB'),
      ],
    }
  }
  if (host === 'defillama.com') {
    const id = path.match(/^\/(?:chain|protocol)\/([a-z0-9][a-z0-9-]{0,63})$/i)?.[1]
    if (!id) return
    const fees =
      'https://api.llama.fi/summary/fees/' +
      id.toLowerCase() +
      '?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true'
    return {
      subject: id,
      metrics: [
        metric('DefiLlama', 'Fees · 24 h', fees, 'total24h', 'USD'),
        metric('DefiLlama', 'Fees · 7 days', fees, 'total7d', 'USD'),
      ],
    }
  }
  if (host === 'npmjs.com') {
    const name = path.match(
      /^\/package\/((?:@[a-z0-9_-][a-z0-9_.-]*\/)?[a-z0-9_-][a-z0-9_.-]*)$/i,
    )?.[1]
    if (!name || name.length > 214) return
    const downloads = 'https://api.npmjs.org/downloads/point/'
    const suffix = '/' + name.replace('/', '%2F')
    return {
      subject: name,
      metrics: [
        metric('npm', 'Downloads · 7 days', downloads + 'last-week' + suffix, 'downloads'),
        metric('npm', 'Downloads · 30 days', downloads + 'last-month' + suffix, 'downloads'),
        metric('npm', 'Downloads · last day', downloads + 'last-day' + suffix, 'downloads'),
      ],
    }
  }
  if (host === 'github.com' || host === 'huggingface.co') {
    const repo = path.match(/^\/([\w-]{1,96})\/([\w.-]{1,100})$/)
    if (
      !repo ||
      /^(?:api|settings|topics|orgs|users|collections|spaces|datasets|models|docs|blog|marketplace|features|explore|sponsors|login|search)$/i.test(
        repo[1],
      )
    )
      return
    const subject = path.slice(1)
    if (host === 'github.com') {
      const api = 'https://api.github.com/repos/' + subject
      return {
        subject,
        metrics: [
          metric('GitHub', 'Stars', api, 'stargazers_count'),
          metric('GitHub', 'Forks', api, 'forks_count'),
          metric('GitHub', 'Open issues and pull requests', api, 'open_issues_count'),
        ],
      }
    }
    const model = 'https://huggingface.co/api/models/' + subject
    return {
      subject,
      metrics: [
        metric('Hugging Face', 'Downloads · 30 days', model, 'downloads'),
        metric('Hugging Face', 'Likes', model, 'likes'),
      ],
    }
  }
  return quoteFor(host, path, url.searchParams)
}
