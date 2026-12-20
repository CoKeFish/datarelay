// Reflector: the price of XLM in US dollars, read from its oracle contract on Testnet.
// The service pays its fees in XLM and a deposit is held in dollars, so a quote needs it.
import { connectReader } from '../src/chain'

/** Reflector's feed of market prices on Testnet. It quotes in US dollars. */
export const reflectorId = 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63'
/** Reflector updates every five minutes. A price this old means its feed stopped. */
const tooOld = 3600

type Price = { price: bigint; timestamp: bigint }
type Reflector = {
  decimals: () => Promise<{ result: number }>
  lastprice: (args: { asset: { tag: 'Other'; values: [string] } }) => Promise<{
    result: Price | undefined
  }>
}
/** A price counts only while it is recent, as with any oracle. */
export function priceOf(found: Price | undefined, decimals: number, now: number) {
  if (!found) throw Error('Reflector has no price of XLM now.')
  if (now - Number(found.timestamp) > tooOld) throw Error('The price of XLM at Reflector is old.')
  const price = Number(found.price) / 10 ** decimals
  if (!(price > 0)) throw Error('Reflector has no price of XLM now.')
  return { usdPerXlm: price, at: Number(found.timestamp) }
}
export async function xlmInDollars() {
  const reflector = await connectReader<Reflector>(reflectorId)
  const [{ result: decimals }, { result: found }] = await Promise.all([
    reflector.decimals(),
    reflector.lastprice({ asset: { tag: 'Other', values: ['XLM'] } }),
  ])
  return priceOf(found, decimals, Date.now() / 1000)
}
