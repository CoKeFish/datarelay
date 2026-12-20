// Deposits that pay for the updates of an oracle. Anyone can open one. The money waits in
// an escrow of Trustless Work with these roles:
//   - the payer approves each part, and a second address of theirs signs any return;
//   - this service says when the readings of a part are published, and receives the part.
// So nothing reaches the service without the payer's signature, and the payer can take
// back whatever was not paid yet without asking the service.
// Each payer has their own deposit on an oracle, so one that nobody finishes stops nobody.
// Two of them can cover the same readings: the first approved part pays for those, and
// the service never collects them again.
import { StrKey } from '@stellar/stellar-sdk'
import { registryId, testDollar } from '../src/chain'
import {
  isOver,
  planDeposit,
  type Cover,
  type DepositState,
  type Part,
  type Plan,
} from '../src/deposit'
import { callOf, consentsOnlyTo, type Escrows, type Milestone } from './escrow'

/** What this server remembers of a deposit. Everything else is read from its escrow. */
export type Deposit = {
  feed: number
  contract: string
  payer: string
  refunder: string
  parts: Part[]
  usdPerXlm: number
  /** Seconds. */
  opened: number
  /** Every part was paid or returned, or the money never arrived. */
  over?: boolean
  /** The parts this service collected, by their place. */
  collected?: number[]
  /** Only the payer can move it now, so the rounds leave it alone until they do. */
  rested?: boolean
}
export type DepositStore = {
  read: () => Promise<Deposit[]>
  write: (all: Deposit[]) => Promise<unknown>
}
export type Tools = {
  escrows: Escrows
  store: DepositStore
  /** The service: its address, its signature and its turn to sign. */
  address: string
  sign: (call: ReturnType<typeof callOf>) => string
  inTurn: <T>(work: () => Promise<T>) => Promise<T>
  /** What the registry says of an oracle. */
  feed: (id: number) => Promise<{ publisher: string; maxAge: number; seq: number }>
  price: () => Promise<{ usdPerXlm: number }>
  fee?: () => Pick<Plan, 'feePerReading' | 'feeUpdatedAt'>
  read: (contract: string) => Promise<{ milestones: Milestone[]; balance: bigint }>
}

/** The status this service writes on a part whose readings are published. */
const delivered = 'delivered'
/** A deposit whose money never arrived gives up its place after this many seconds. */
const abandonedAfter = 900
/** What a payer may ask for. Each one is a call that only the payer can sign. */
export const payerActions = ['fund', 'approve', 'dispute', 'return'] as const
export type PayerAction = (typeof payerActions)[number]
const now = () => Math.floor(Date.now() / 1000)
const isAccount = (text: unknown): text is string =>
  typeof text === 'string' && StrKey.isValidEd25519PublicKey(text)

export function createDeposits(tools: Tools) {
  const { escrows, store, address } = tools
  /** Build a call of this service, check what it consents to, sign it and send it. */
  const sendOwn = (path: string, body: unknown, contract?: string) =>
    tools.inTurn(async () => {
      const call = consentsOnlyTo(callOf(await escrows.build(path, body)))
      if (call.source !== address || (contract && call.contract !== contract))
        throw Error('Trustless Work returned a call for another account or contract.')
      return escrows.send(tools.sign(call))
    })
  /** The deposits change one at a time, so two requests never write over each other. */
  let writing: Promise<unknown> = Promise.resolve()
  function change(edit: (all: Deposit[]) => Deposit[]) {
    const mine = writing.then(async () => store.write(edit(await store.read())))
    writing = mine.catch(() => undefined)
    return mine
  }
  const latestOf = async (feed: number, payer?: string) =>
    (await store.read()).filter((d) => d.feed === feed && (!payer || d.payer === payer)).at(-1)
  const update = (contract: string, news: Partial<Deposit>) =>
    change((all) => all.map((d) => (d.contract === contract ? { ...d, ...news } : d)))
  /** Whether another deposit already paid for any reading of this part. */
  const isCovered = (all: Deposit[], { feed, contract }: Deposit, part: Part) =>
    all.some(
      (other) =>
        other.feed === feed &&
        other.contract !== contract &&
        other.collected?.some((i) => {
          const paid = other.parts[i]
          return paid.from <= part.to && part.from <= paid.to
        }),
    )
  /** Note that a part is being collected, unless another deposit paid for its readings first. */
  async function reserve(deposit: Deposit, index: number) {
    let free = false
    await change((all) => {
      free = !isCovered(all, deposit, deposit.parts[index])
      if (!free) return all
      return all.map((d) =>
        d.contract === deposit.contract
          ? { ...d, collected: [...new Set([...(d.collected ?? []), index])] }
          : d,
      )
    })
    return free
  }

  async function quote(feed: number, cover: Cover): Promise<Plan> {
    const found = await tools.feed(feed)
    if (found.publisher !== address) throw Error('This oracle is not kept updated by this service.')
    const { usdPerXlm } = await tools.price()
    const estimate = tools.fee?.()
    return {
      ...planDeposit(found.maxAge, found.seq, cover, usdPerXlm, estimate?.feePerReading),
      feeUpdatedAt: estimate?.feeUpdatedAt,
    }
  }

  /** What the escrow and the registry say now about a deposit. */
  async function look(deposit: Deposit): Promise<DepositState> {
    const [{ milestones, balance }, { seq }, all] = await Promise.all([
      tools.read(deposit.contract),
      tools.feed(deposit.feed),
      store.read(),
    ])
    const parts = deposit.parts.map((part, i) => {
      const stored = milestones[i]
      return {
        ...part,
        claimed: stored?.status === delivered,
        evidence: stored?.evidence ?? '',
        approved: Boolean(stored?.approved),
        paid: Boolean(stored?.released),
        disputed: Boolean(stored?.disputed),
        returned: Boolean(stored?.resolved),
        covered: isCovered(all, deposit, part),
      }
    })
    const funded = balance > 0n || parts.some((part) => part.paid || part.returned)
    const over = Boolean(deposit.over) || isOver({ parts })
    const { feed, contract, payer, refunder, opened, usdPerXlm } = deposit
    const base = { feed, contract, payer, refunder, service: address, opened, usdPerXlm }
    return { ...base, funded, over, seq, parts }
  }
  const milestoneIndex = String

  /**
   * Create the escrow of a deposit. This service pays for creating it and takes no fee
   * from it. The answer carries the transfer of the money, for the payer to sign.
   */
  async function open(
    feed: number,
    cover: Cover,
    payer: unknown,
    refunder: unknown,
    expectedTotal?: number,
  ) {
    if (!isAccount(payer) || !isAccount(refunder))
      throw Error('A deposit needs two accounts of the payer.')
    if (payer === refunder || [payer, refunder].includes(address))
      throw Error('The two accounts of the payer must differ, and neither can be the service.')
    const current = await latestOf(feed, payer)
    if (current && !current.over) {
      const state = await look(current)
      const waiting = !state.funded && now() - current.opened < abandonedAfter
      if (state.funded ? !state.over : waiting)
        throw Error('You already have a deposit on this oracle.')
    }
    const plan = await quote(feed, cover)
    if (expectedTotal !== undefined && expectedTotal !== plan.total)
      throw Error('The deposit amount changed. Review the new quote.')
    const { parts } = plan
    const opened = now()
    const last = parts.at(-1)!
    const { contract } = await sendOwn('/deployer/multi-release', {
      signer: address,
      engagementId: `datarelay-${feed}-${opened}`,
      title: `Updates of DataRelay oracle ${feed}`,
      description:
        `Pays the network fees of readings ${parts[0].from} to ${last.to} of oracle ${feed} ` +
        `in registry ${registryId}. A part is paid after its readings are published.`,
      roles: {
        approver: payer,
        serviceProvider: address,
        platformAddress: address,
        releaseSigner: address,
        disputeResolver: refunder,
      },
      platformFee: 0,
      // The API names the asset by its issuer and finds the token contract itself.
      trustline: { address: testDollar.getIssuer(), symbol: testDollar.getCode() },
      milestones: parts.map((part) => ({
        description: `Readings ${part.from} to ${part.to} of oracle ${feed}`,
        amount: part.amount,
        receiver: address,
      })),
    })
    if (!contract) throw Error('Trustless Work did not say where the escrow is.')
    const { usdPerXlm } = plan
    const deposit: Deposit = { feed, contract, payer, refunder, parts, usdPerXlm, opened }
    await change((all) => [
      ...all.map((d) =>
        d.feed === feed && d.payer === payer && !d.over ? { ...d, over: true } : d,
      ),
      deposit,
    ])
    return { deposit: await look(deposit), sign: await callFor(deposit, 'fund', 0) }
  }

  /** A call of the payer, unsigned. It always goes to the escrow of that deposit. */
  async function callFor(deposit: Deposit, action: PayerAction, index: number) {
    const { contract: contractId, payer, refunder, parts } = deposit
    const part = parts[index]
    if (!part) throw Error('This deposit has no such part.')
    const at = { contractId, milestoneIndex: milestoneIndex(index) }
    const total = parts.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100
    const [path, body, signer] = {
      fund: ['fund-escrow', { contractId, signer: payer, amount: total }, payer],
      approve: ['approve-milestone', { ...at, approver: payer }, payer],
      dispute: ['dispute-milestone', { ...at, signer: payer }, payer],
      return: [
        'resolve-milestone-dispute',
        {
          ...at,
          disputeResolver: refunder,
          distributions: [{ address: payer, amount: part.amount }],
        },
        refunder,
      ],
    }[action] as [string, unknown, string]
    const text = await escrows.build('/escrow/multi-release/' + path, body)
    const call = callOf(text)
    if (call.contract !== contractId || call.source !== signer)
      throw Error('Trustless Work returned a call for another account or contract.')
    return { xdr: text, signer }
  }
  async function prepare(contract: unknown, action: PayerAction, index: number) {
    const all = await store.read()
    const deposit = all.find((d) => d.contract === contract && !d.over)
    if (!deposit) throw Error('This oracle has no open deposit.')
    const part = deposit.parts[index]
    if (action === 'approve' && part && isCovered(all, deposit, part))
      throw Error('Another deposit already paid for these readings. Take this part back.')
    return callFor(deposit, action, index)
  }

  /**
   * Send what the payer signed. Only a call to the escrow of an open deposit, from one of
   * its two accounts, goes through: this server lends its key at Trustless Work to nothing else.
   */
  async function relay(signedXdr: unknown) {
    if (typeof signedXdr !== 'string' || signedXdr.length > 20_000)
      throw Error('Send the signed transaction.')
    const call = callOf(signedXdr)
    const deposit = (await store.read()).find((d) => d.contract === call.contract && !d.over)
    if (!deposit || ![deposit.payer, deposit.refunder].includes(call.source))
      throw Error('This transaction is not for an open deposit.')
    await escrows.send(signedXdr)
    // An approval is paid at once. The next round looks again, in case that fails.
    if (deposit.rested) await update(deposit.contract, { rested: false })
    await settleOne(deposit).catch(() => undefined)
    return look(deposit)
  }

  /** Claim the parts whose readings are published and collect the parts already approved. */
  async function settleOne(deposit: Deposit) {
    const state = await look(deposit)
    const done = { claimed: [] as string[], paid: [] as string[], idle: false }
    const name = (i: number) => `${deposit.feed}:${i + 1}`
    if (!state.funded) {
      if (now() - deposit.opened >= abandonedAfter) await update(deposit.contract, { over: true })
      return done
    }
    const { contract: contractId, feed } = deposit
    for (const [i, part] of state.parts.entries()) {
      if (part.paid || part.returned || part.disputed || part.covered) continue
      const at = { contractId, milestoneIndex: milestoneIndex(i) }
      if (!part.claimed && state.seq >= part.to) {
        const newEvidence =
          `Reading ${part.to} of oracle ${feed} is published. ` +
          `Check that get_feed(${feed}).seq is ${part.to} or more on registry ${registryId}.`
        const claim = { ...at, newStatus: delivered, newEvidence, serviceProvider: address }
        await sendOwn('/escrow/multi-release/change-milestone-status', claim, contractId)
        done.claimed.push(name(i))
        part.claimed = true
      }
      if (part.approved && (await reserve(deposit, i))) {
        const release = { ...at, releaseSigner: address }
        await sendOwn('/escrow/multi-release/release-milestone-funds', release, contractId)
        done.paid.push(name(i))
        part.paid = true
      }
    }
    if (isOver(state)) await update(deposit.contract, { over: true })
    done.idle = state.parts.every(
      (part) => part.claimed || part.paid || part.returned || part.disputed || part.covered,
    )
    return done
  }

  return {
    quote,
    open,
    prepare,
    relay,
    /**
     * The last deposit of this payer on an oracle, or the last of anyone when they have
     * none. Open or finished, as its escrow shows it now.
     */
    async state(feed: number, payer?: string) {
      const deposit = (payer && (await latestOf(feed, payer))) || (await latestOf(feed))
      return deposit ? look(deposit) : null
    },
    /** One pass over the open deposits. A deposit that fails never stops the others. */
    async settle() {
      const done = { claimed: [] as string[], paid: [] as string[], failed: [] as string[] }
      for (const deposit of (await store.read()).filter((d) => !d.over && !d.rested)) {
        try {
          const { claimed, paid, idle } = await settleOne(deposit)
          done.claimed.push(...claimed)
          done.paid.push(...paid)
          if (idle) await update(deposit.contract, { rested: true })
        } catch {
          done.failed.push(String(deposit.feed))
        }
      }
      return done
    },
  }
}
export type Deposits = ReturnType<typeof createDeposits>
