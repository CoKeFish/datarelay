export const ODFL = 'https://www.odfl.com/us/en/resources/fuel-surcharge.html'
/** Public addresses of different kinds, to try without having one at hand. */
export const examplePages = {
  // A page with a table: the reference rates of the European Central Bank.
  rates:
    'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html',
  // A store page: the price of a game, with its currency.
  store: 'https://store.steampowered.com/app/413150/Stardew_Valley/?cc=co',
  // A JSON list: the assets of the Stellar network, one row for each.
  assets: 'https://api.stellar.expert/explorer/public/asset/?limit=30&order=desc&sort=rating',
}
export const EIA = 'https://www.eia.gov/petroleum/gasdiesel/'
export const sources = {
  xlm: {
    name: 'Stellar price',
    url: 'https://api.coinbase.com/v2/prices/XLM-USD/spot',
    org: 'Coinbase',
    field: 'XLM / USD',
    unit: 'USD',
    digits: 5,
    value: 0.11478,
    interval: 5,
    color: '#5235ed',
  },
  container: {
    name: 'Container surcharge',
    url: ODFL,
    org: 'Old Dominion',
    field: 'Container · ODFL 705',
    unit: '%',
    digits: 2,
    value: 62.3,
    interval: 1440,
    color: '#0b805c',
  },
  eur: {
    name: 'EUR / USD rate',
    url: 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',
    org: 'European Central Bank',
    field: 'EUR / USD',
    unit: 'USD',
    digits: 4,
    value: 1.0704,
    interval: 60,
    color: '#1d65bf',
  },
  diesel: {
    name: 'US diesel price',
    url: EIA,
    org: 'US Energy Information Administration',
    field: 'US on-highway diesel',
    unit: 'USD/gal',
    digits: 3,
    value: 5.015,
    interval: 1440,
    color: '#aa500a',
  },
  temp: {
    name: 'New York temperature',
    url: 'https://api.open-meteo.com/v1/forecast?latitude=40.71&longitude=-74.01&current=temperature_2m',
    org: 'Open-Meteo',
    field: 'Current temperature',
    unit: '°C',
    digits: 1,
    value: 1.1,
    interval: 15,
    color: '#08728f',
  },
  ltl: {
    name: 'LTL fuel surcharge',
    url: ODFL,
    org: 'Old Dominion',
    field: 'Less than truckload · LTL',
    unit: '%',
    digits: 2,
    value: 40.82,
    interval: 1440,
    color: '#0b805c',
  },
  gas: {
    name: 'US gasoline price',
    url: EIA,
    org: 'US Energy Information Administration',
    field: 'US regular gasoline',
    unit: 'USD/gal',
    digits: 3,
    value: 3.393,
    interval: 1440,
    color: '#aa500a',
  },
} as const

export type Key = keyof typeof sources
export const keys = Object.keys(sources) as Key[]
export type FreightKey = 'container' | 'ltl'
export const isFreight = (key: string): key is FreightKey => key === 'container' || key === 'ltl'
export type Reading = {
  value: number
  evidence: string
  start?: string
  end?: string
  sourceDate?: string
  comparison?: { value: number; time: number }
  time: number
  sample: boolean
  hash?: string
  /** Where the value sits in the page, to show it there. */
  spot?: { before: string; text: string }
}
export const choices = (val: string) => {
  try {
    const url = new URL(val.includes('://') ? val.trim() : 'https://' + val.trim())
    url.hash = ''
    return keys.filter((k) => sources[k].url.replace(/\/$/, '') === url.href.replace(/\/$/, ''))
  } catch {
    return []
  }
}
export const periods: Record<number, string> = {
  5: '5 minutes',
  15: '15 minutes',
  60: 'hour',
  360: '6 hours',
  1440: 'day',
}
export const intervalName = (min: number) =>
  min < 60 ? min + 'm' : min === 1440 ? '24h' : min / 60 + 'h'
export function sample(key: Key, time = Date.now()): Reading {
  const { value, field, unit } = sources[key]
  const dates =
    key === 'container'
      ? { start: '2026-12-16', end: '2026-12-22' }
      : key === 'ltl'
        ? { start: '2026-12-23', end: '2026-12-29' }
        : {}
  return {
    value,
    time,
    sample: true,
    ...dates,
    evidence: [field, value, unit, dates.start, dates.end].filter(Boolean).join(' · '),
  }
}
export const valueText = (k: Key, n: number) => n.toFixed(sources[k].digits)
export const hostname = (key: Key) => new URL(sources[key].url).hostname.replace(/^www\./, '')
