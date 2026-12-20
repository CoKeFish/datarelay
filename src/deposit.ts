// A deposit that pays for the updates of one oracle. The money waits in an escrow of
// Trustless Work and leaves it in parts, each one after its readings are on the registry.
// Shared by the page and the service, so both name the same parts and the same amounts.
import { refreshSeconds, updateFee } from './rule'

/** Budget presets in seconds at full publication frequency. No time-based charges. */
export const covers = { hour: 3600, day: 86400, week: 7 * 86400, month: 30 * 86400 }
export type Cover = keyof typeof covers
export const publicationBudget = (every: number, cover: Cover) => Math.floor(covers[cover] / every)
export const isCover = (text: string): text is Cover => Object.hasOwn(covers, text)
/** A deposit is paid in this many parts at most, so its payer approves a few times. */
export const mostParts = 4

/** Readings `from` to `to` of the oracle, counted as the registry counts them, and their price. */
export type Part = { from: number; to: number; amount: number }
export type Plan = {
  readings: number
  parts: Part[]
  /** In test USDC, as every amount of a deposit. */
  total: number
  /** Network fee of one reading, in XLM, and the price of XLM used to turn it into dollars. */
  feePerReading: number
  feeUpdatedAt?: number
  usdPerXlm: number
}

const cents = (amount: number) => Math.max(1, Math.ceil(amount * 100 - 1e-9))
/**
 * The next N publications cost the network fee of each,
 * split into equal parts. A part costs one cent at least, the smallest amount worth moving.
 * `seq` is how many readings the oracle has now: the deposit pays for the ones after it.
 */
export function planDeposit(
  maxAge: number,
  seq: number,
  cover: Cover,
  usdPerXlm: number,
  /** Estimated XLM for one publication. */
  fee = updateFee,
): Plan {
  const readings = publicationBudget(refreshSeconds(maxAge), cover)
  if (readings < 1) throw Error('This oracle is not updated that often. Cover a longer time.')
  if (!(usdPerXlm > 0) || !Number.isFinite(usdPerXlm))
    throw Error('The price of XLM is unavailable.')
  if (!(fee > 0) || !Number.isFinite(fee)) throw Error('The publication fee is unavailable.')
  const count = Math.min(mostParts, readings)
  const parts: Part[] = []
  let last = seq
  for (let i = 0; i < count; i++) {
    // The first parts take the readings that an even split leaves over.
    const size = Math.floor(readings / count) + (i < readings % count ? 1 : 0)
    const amount = cents(size * fee * usdPerXlm) / 100
    parts.push({ from: last + 1, to: last + size, amount })
    last += size
  }
  const total = parts.reduce((sum, part) => sum + cents(part.amount), 0) / 100
  return { readings, parts, total, feePerReading: fee, usdPerXlm }
}

/** What the escrow says about one part. */
export type PartState = Part & {
  /** The service said its readings are published, and wrote where to check it. */
  claimed: boolean
  evidence: string
  /** The payer agreed. Only then can the part be paid. */
  approved: boolean
  /** Paid to the service. */
  paid: boolean
  /** The payer asked for it back, and then got it. */
  disputed: boolean
  returned: boolean
  /** Another deposit paid for its readings first. The service leaves it to the payer. */
  covered: boolean
}
export type DepositState = {
  feed: number
  /** The escrow contract that holds the money. */
  contract: string
  payer: string
  /** A second address of the payer. It signs the return of what was not used. */
  refunder: string
  /** The service: it receives each part once the payer approves it. */
  service: string
  opened: number
  /** Whether the payer already sent the money to the escrow. */
  funded: boolean
  /** Every part was paid or returned, or the money never arrived in time. */
  over: boolean
  /** Readings the oracle has now. */
  seq: number
  parts: PartState[]
  usdPerXlm: number
}
/** Where a part stands, in the order a payer cares about. */
export function partStatus(part: PartState, seq: number) {
  if (part.paid) return 'paid'
  if (part.returned) return 'returned'
  if (part.disputed) return 'returning'
  if (part.covered) return 'covered'
  if (part.approved) return 'approved'
  return part.claimed || seq >= part.to ? 'delivered' : 'waiting'
}
/** A deposit ends when every part was paid or returned. */
export const isOver = (state: Pick<DepositState, 'parts'>) =>
  state.parts.every((part) => part.paid || part.returned)
/** The parts a payer can still take back: not published yet, or paid by another deposit. */
export const leftOf = (state: DepositState) =>
  state.parts
    .map((part, index) => ({ part, index }))
    .filter(
      ({ part }) =>
        !part.paid &&
        !part.returned &&
        (part.covered || (!part.approved && !part.claimed && state.seq < part.to)),
    )
