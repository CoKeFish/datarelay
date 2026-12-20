// A transaction that the network received and undid. It pays a fee, changes nothing else,
// and leaves behind why it failed: this reads that, so nobody has to look for it later.
import { reason } from './reasons'

/** The part of a node's answer that says why. A node can be set up to leave it out. */
type Found = { diagnosticEventsXdr?: unknown[]; resultXdr?: unknown }

/** The contract refused a call when it was simulated, so no transaction was sent. */
export class Refused extends Error {
  constructor(
    message: string,
    /** The error number of the contract. */
    readonly code?: number,
  ) {
    super(message)
  }
}

export class Undone extends Error {
  /** The transaction, to look it up on any explorer. */
  hash: string
  /** What the network answered, such as "storage exceeded_limit". */
  code: string
  /**
   * The registry changed after the transaction was built, so it named entries that were no
   * longer the right ones. Building it again is the only case where trying twice helps.
   */
  late: boolean
  constructor(hash: string, code: string, detail: string) {
    const late = code === 'storage exceeded_limit'
    const known = reason[Number(/^contract (\d+)$/.exec(code)?.[1])]
    super(
      late
        ? 'Another oracle was registered at the same moment. Try again.'
        : (known ?? `Testnet rejected the transaction. ${code} · ${hash.slice(0, 12)}`),
      { cause: detail ? Error(detail) : undefined },
    )
    this.hash = hash
    this.code = code
    this.late = late
  }
}

type Said = { symbol?: string; string?: string; vec?: Said[]; error?: Record<string, unknown> }
type Event = { event?: { body?: { v0?: { topics?: Said[]; data?: Said } } } }
/** XDR values print as plain objects, with their names. Large numbers need help. */
const plain = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value ?? null, (_, v) => (typeof v === 'bigint' ? String(v) : v)),
  ) as unknown

/** The first error that the contracts left, which is the one that started the failure. */
export function undone(hash: string, found: Found) {
  for (const { event } of (plain(found.diagnosticEventsXdr) ?? []) as Event[]) {
    const { topics, data } = event?.body?.v0 ?? {}
    const error = topics?.[0]?.symbol === 'error' && topics[1]?.error
    if (!error) continue
    const [[kind, value]] = Object.entries(error)
    const text = (data?.vec ?? [data]).map((said) => said?.string).filter(Boolean)
    return new Undone(hash, `${kind} ${value}`, text.join(' '))
  }
  const outer = plain(found.resultXdr) as { result?: unknown } | null
  return new Undone(hash, 'no reason given', JSON.stringify(outer?.result ?? ''))
}

/**
 * Register something that the contract numbers. A transaction has to name the entries it
 * writes, with the next number in them, before it is sent. When another account takes that
 * number in the same ledger, the network undoes ours. Build it again: once, and for that
 * reason only, so that no other failure is hidden behind a second try.
 */
export async function numbered<T>(
  attempt: () => Promise<T>,
  again: (lost: Undone) => void = () => {},
) {
  try {
    return await attempt()
  } catch (error) {
    if (!(error instanceof Undone && error.late)) throw error
    again(error)
    return attempt()
  }
}
