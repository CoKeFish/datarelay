import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  Account,
  Address,
  Asset,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk'
import { createDeposits, type Deposit, type Tools } from '../server/deposit'
import { callOf, consentsOnlyTo, escrowApi, milestoneOf, type Milestone } from '../server/escrow'
import { priceOf } from '../server/reflector'
import { networkPassphrase } from '../src/chain'
import { leftOf, partStatus, planDeposit } from '../src/deposit'

const account = () => Keypair.random().publicKey()
const contractId = (byte: number) => StrKey.encodeContract(Buffer.alloc(32, byte))
/** A transaction as the API returns it: one call to a contract, signed by nobody. */
function callTo(source: string, contract: string, auth?: xdr.SorobanAuthorizationEntry[]) {
  return new TransactionBuilder(new Account(source, '1'), { fee: '100', networkPassphrase })
    .addOperation(Operation.invokeContractFunction({ contract, function: 'call', args: [], auth }))
    .setTimeout(0)
    .build()
    .toXDR()
}
const invocation = (contract: string, inside: xdr.SorobanAuthorizedInvocation[] = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contract).toScAddress(),
        functionName: 'call',
        args: [],
      }),
    ),
    subInvocations: inside,
  })
const bySource = (root: xdr.SorobanAuthorizedInvocation) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: root,
  })

test('a deposit pays for the readings due in the time covered, in equal parts', () => {
  // An oracle checked every five minutes: its readings stay valid for fifteen.
  const plan = planDeposit(900, 164, 'hour', 0.12)
  assert.equal(plan.readings, 12)
  assert.deepEqual(
    plan.parts.map(({ from, to }) => [from, to]),
    [
      [165, 167],
      [168, 170],
      [171, 173],
      [174, 176],
    ],
  )
  // Three readings at 0.112 XLM and 0.12 USD are 0.04032 USD: five cents, rounded up.
  assert.deepEqual(
    plan.parts.map((part) => part.amount),
    [0.05, 0.05, 0.05, 0.05],
  )
  assert.equal(plan.total, 0.2)
  // With the fee the service was last charged, the same readings cost what they cost now.
  const measured = planDeposit(900, 164, 'hour', 0.12, 0.2)
  assert.equal(measured.feePerReading, 0.2)
  assert.equal(measured.parts[0].amount, 0.08)
  // Seven readings do not split evenly: the first parts take what is left over.
  const week = planDeposit(3 * 86400, 0, 'week', 0.12)
  assert.deepEqual(
    week.parts.map(({ from, to }) => to - from + 1),
    [2, 2, 2, 1],
  )
  // An oracle checked once a day has no reading due in an hour.
  assert.throws(() => planDeposit(3 * 86400, 0, 'hour', 0.12), /longer time/)
  assert.throws(() => planDeposit(900, 0, 'hour', 0), /price of XLM/)
  // One reading is one part.
  assert.equal(planDeposit(3 * 86400, 5, 'day', 0.12).parts.length, 1)
})

test('a price of Reflector counts only while it is recent', () => {
  const now = 1_800_000_000
  const found = { price: 12_057_861_656_716n, timestamp: BigInt(now - 150) }
  assert.equal(priceOf(found, 14, now).usdPerXlm, 0.12057861656716)
  assert.throws(() => priceOf({ ...found, timestamp: BigInt(now - 7200) }, 14, now), /old/)
  assert.throws(() => priceOf(undefined, 14, now), /no price/)
  assert.throws(() => priceOf({ ...found, price: 0n }, 14, now), /no price/)
})

test('the parts of an escrow read the same from both versions of its contract', () => {
  const base = { amount: 400000n, status: 'delivered', evidence: 'Reading 167' }
  const first = milestoneOf({
    ...base,
    flags: { approved: true, released: false, disputed: false, resolved: false },
  })
  const later = milestoneOf({
    ...base,
    approvals: { target: 1, approval_count: 1 },
    released: false,
    dispute: { is_disputed: false, resolved: false },
  })
  assert.deepEqual(first, later)
  assert.equal(first.approved, true)
  const waiting = milestoneOf({ ...base, approvals: { target: 1, approval_count: 0 } })
  assert.equal(waiting.approved, false)
})

test('the server signs a call built elsewhere only when it consents to nothing more', () => {
  const service = account()
  const escrow = contractId(1)
  const token = contractId(2)
  assert.equal(callOf(callTo(service, escrow)).contract, escrow)
  assert.equal(callOf(callTo(service, escrow)).source, service)
  // A payment is not a call to a contract, and two calls are one too many.
  const payment = new TransactionBuilder(new Account(service, '1'), {
    fee: '100',
    networkPassphrase,
  })
    .addOperation(Operation.payment({ destination: account(), asset: Asset.native(), amount: '5' }))
    .setTimeout(0)
    .build()
    .toXDR()
  assert.throws(() => callOf(payment), /one call/)
  // Consent to the call itself is expected.
  consentsOnlyTo(callOf(callTo(service, escrow, [bySource(invocation(escrow))])))
  // Consent that also covers a transfer of the service's own tokens is not.
  const withTransfer = [bySource(invocation(escrow, [invocation(token)]))]
  assert.throws(() => consentsOnlyTo(callOf(callTo(service, escrow, withTransfer))), /more than/)
  // Nor is consent to a call on another contract.
  const elsewhere = [bySource(invocation(token))]
  assert.throws(() => consentsOnlyTo(callOf(callTo(service, escrow, elsewhere))), /more than/)
})

test('the settings of Trustless Work are optional and must use HTTPS', () => {
  assert.equal(escrowApi('', ''), undefined)
  assert.equal(escrowApi(' key ')?.url, 'https://dev.api.trustlesswork.com')
  assert.equal(escrowApi('key', 'https://api.example.org/v1')?.url, 'https://api.example.org')
  assert.throws(() => escrowApi('key', 'http://api.example.org'), /HTTPS/)
})

/** A service with a pretend escrow API, registry and escrow contract. */
function pretend(fee?: Tools['fee']) {
  const service = account()
  const escrow = contractId(7)
  const factory = contractId(9)
  let saved: Deposit[] = []
  const world = {
    service,
    escrow,
    seq: 164,
    balance: 0n,
    milestones: [] as Milestone[],
    /** The parts of one escrow, when a test has more than one. */
    partsOf: {} as Record<string, Milestone[]>,
    looks: 0,
    asked: [] as { path: string; body: Record<string, unknown> }[],
    sent: [] as string[],
    saved: () => saved,
    age(seconds: number) {
      saved = saved.map((deposit) => ({ ...deposit, opened: deposit.opened - seconds }))
    },
  }
  const signerOf = (body: Record<string, unknown>) =>
    (body.signer ??
      body.approver ??
      body.serviceProvider ??
      body.releaseSigner ??
      body.disputeResolver) as string
  const tools: Tools = {
    address: service,
    escrows: {
      async build(path, sentBody) {
        const body = sentBody as Record<string, unknown>
        world.asked.push({ path, body })
        return callTo(signerOf(body), (body.contractId as string) ?? factory)
      },
      async send(signed) {
        world.sent.push(signed)
        return { contract: callOf(signed).contract === factory ? world.escrow : undefined }
      },
    },
    store: { read: async () => saved, write: async (all) => void (saved = all) },
    sign: ({ tx }) => tx.toXDR(),
    inTurn: (work) => work(),
    feed: async () => ({ publisher: service, maxAge: 900, seq: world.seq }),
    price: async () => ({ usdPerXlm: 0.12 }),
    fee,
    read: async (contract) => {
      world.looks++
      return { milestones: world.partsOf[contract] ?? world.milestones, balance: world.balance }
    },
  }
  const blank: Milestone = {
    amount: 400000n,
    status: 'pending',
    evidence: '',
    approved: false,
    released: false,
    disputed: false,
    resolved: false,
  }
  return { world, deposits: createDeposits(tools), blank }
}

test('a repriced quote requires review before the escrow is created and never reprices a deposit', async () => {
  let feePerReading = 0.1
  const { world, deposits } = pretend(() => ({ feePerReading, feeUpdatedAt: 100 }))
  const [payer, refunder] = [account(), account()]
  const quote = await deposits.quote(34, 'hour')
  assert.equal(quote.feeUpdatedAt, 100)
  assert.equal(quote.total, 0.16)
  feePerReading = 0.112
  await assert.rejects(deposits.open(34, 'hour', payer, refunder, quote.total), /amount changed/)
  assert.equal(world.asked.length, 0)
  await deposits.open(34, 'hour', payer, refunder, 0.2)
  feePerReading = 0.3
  assert.deepEqual(
    (await deposits.state(34))?.parts.map((p) => p.amount),
    [0.05, 0.05, 0.05, 0.05],
  )
})

test('opening a deposit creates its escrow and hands the payer the transfer to sign', async () => {
  const { world, deposits } = pretend()
  const [payer, refunder] = [account(), account()]
  await assert.rejects(deposits.open(34, 'hour', payer, payer), /must differ/)
  await assert.rejects(deposits.open(34, 'hour', payer, world.service), /must differ/)
  await assert.rejects(deposits.open(34, 'hour', contractId(3), refunder), /two accounts/)
  assert.equal(world.asked.length, 0)

  const { deposit, sign } = await deposits.open(34, 'hour', payer, refunder)
  const [created, transfer] = world.asked
  assert.equal(created.path, '/deployer/multi-release')
  // The service is paid and takes no fee. The payer approves and their second account returns.
  assert.deepEqual(created.body.roles, {
    approver: payer,
    serviceProvider: world.service,
    platformAddress: world.service,
    releaseSigner: world.service,
    disputeResolver: refunder,
  })
  assert.equal(created.body.platformFee, 0)
  assert.deepEqual(created.body.trustline, {
    address: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    symbol: 'USDC',
  })
  assert.equal((created.body.milestones as unknown[]).length, 4)
  assert.equal(transfer.path, '/escrow/multi-release/fund-escrow')
  assert.deepEqual(transfer.body, { contractId: world.escrow, signer: payer, amount: 0.2 })
  assert.equal(sign.signer, payer)
  assert.equal(callOf(sign.xdr).contract, world.escrow)
  assert.equal(deposit.funded, false)
  assert.equal(deposit.parts[0].from, 165)
  // One deposit at a time, until it ends or its money never arrives.
  await assert.rejects(deposits.open(34, 'hour', payer, refunder), /already have a deposit/)
  world.age(1000)
  await deposits.open(34, 'day', payer, refunder)
  assert.deepEqual(
    world.saved().map((d) => Boolean(d.over)),
    [true, false],
  )
})

test('only the payer of an open deposit can send a transaction through this server', async () => {
  const { world, deposits } = pretend()
  const [payer, refunder] = [account(), account()]
  const { sign } = await deposits.open(34, 'hour', payer, refunder)
  await assert.rejects(deposits.relay(callTo(account(), world.escrow)), /not for an open deposit/)
  await assert.rejects(deposits.relay(callTo(payer, contractId(5))), /not for an open deposit/)
  await assert.rejects(deposits.relay(42), /signed transaction/)
  const before = world.sent.length
  await deposits.relay(sign.xdr)
  assert.equal(world.sent.length, before + 1)
})

test('a part is claimed when its readings are published and paid once the payer approves', async () => {
  const { world, deposits, blank } = pretend()
  const [payer, refunder] = [account(), account()]
  await deposits.open(34, 'hour', payer, refunder)
  world.milestones = [blank, blank, blank, blank].map((m) => ({ ...m }))
  const paths = () => world.asked.map((call) => call.path.split('/').at(-1))

  // No money yet: nothing is claimed, however many readings there are.
  world.seq = 170
  assert.deepEqual(await deposits.settle(), { claimed: [], paid: [], failed: [] })
  // With the money in, the two parts whose readings exist are claimed, with where to check.
  world.balance = 1_600_000n
  world.asked.length = 0
  assert.deepEqual((await deposits.settle()).claimed, ['34:1', '34:2'])
  assert.deepEqual(paths(), ['change-milestone-status', 'change-milestone-status'])
  assert.match(String(world.asked[0].body.newEvidence), /Reading 167 of oracle 34/)
  assert.equal(world.asked[0].body.serviceProvider, world.service)
  world.milestones[0].status = world.milestones[1].status = 'delivered'
  const state = (await deposits.state(34))!
  assert.deepEqual(
    state.parts.map((part) => partStatus(part, state.seq)),
    ['delivered', 'delivered', 'waiting', 'waiting'],
  )
  // Nothing is collected before the payer approves.
  world.asked.length = 0
  assert.deepEqual(await deposits.settle(), { claimed: [], paid: [], failed: [] })
  assert.deepEqual(paths(), [])
  world.milestones[0].approved = true
  assert.deepEqual((await deposits.settle()).paid, ['34:1'])
  assert.deepEqual(paths(), ['release-milestone-funds'])
  assert.equal(world.asked[0].body.releaseSigner, world.service)

  // The payer takes back the two parts not delivered: each call is theirs to sign.
  const dispute = await deposits.prepare(world.escrow, 'dispute', 2)
  assert.equal(dispute.signer, payer)
  const back = await deposits.prepare(world.escrow, 'return', 2)
  assert.equal(back.signer, refunder)
  assert.deepEqual(world.asked.at(-1)!.body.distributions, [{ address: payer, amount: 0.05 }])
  await assert.rejects(deposits.prepare(world.escrow, 'approve', 9), /no such part/)

  // Once every part is paid or returned the deposit is over and another can be opened.
  world.milestones[0].released = world.milestones[1].released = true
  world.milestones[2].resolved = world.milestones[3].resolved = true
  await deposits.settle()
  assert.equal((await deposits.state(34))!.over, true)
  await assert.rejects(deposits.prepare(world.escrow, 'approve', 0), /no open deposit/)
  await deposits.open(34, 'hour', payer, refunder)
})

test('a deposit that nobody finishes stops nobody, and a reading is paid for only once', async () => {
  const { world, deposits, blank } = pretend()
  const four = () => [blank, blank, blank, blank].map((m) => ({ ...m }))
  const open = async (contract: string, payer: string) => {
    world.escrow = contract
    world.partsOf[contract] = four()
    world.balance = 2_000_000n
    return deposits.open(34, 'hour', payer, account())
  }
  const [left, other] = [account(), account()]
  const [first, second] = [contractId(7), contractId(8)]
  await open(first, left)
  // The same payer finishes the one they have. Anyone else opens their own.
  await assert.rejects(open(contractId(6), left), /You already have a deposit/)
  await open(second, other)
  assert.deepEqual(
    world.saved().map((d) => [d.contract, Boolean(d.over)]),
    [
      [first, false],
      [second, false],
    ],
  )
  // Each payer sees their own, and a visitor without one sees the latest.
  assert.equal((await deposits.state(34, left))!.contract, first)
  assert.equal((await deposits.state(34, other))!.contract, second)
  assert.equal((await deposits.state(34, account()))!.contract, second)
  assert.equal((await deposits.state(34))!.contract, second)

  // Both cover readings 165 to 176, and all of them are published.
  world.seq = 176
  assert.equal((await deposits.settle()).claimed.length, 8)
  for (const parts of Object.values(world.partsOf)) for (const m of parts) m.status = 'delivered'
  // Nothing is left to do for either until a payer signs, so the rounds stop asking.
  world.looks = 0
  assert.deepEqual(await deposits.settle(), { claimed: [], paid: [], failed: [] })
  assert.equal(world.looks, 0)

  // The second payer approves part 1. The service collects it at once.
  const { xdr: approval } = await deposits.prepare(second, 'approve', 0)
  world.partsOf[second][0].approved = true
  world.asked.length = 0
  await deposits.relay(approval)
  const released = world.asked.filter((call) => call.path.endsWith('release-milestone-funds'))
  assert.deepEqual(
    released.map((call) => [call.body.contractId, call.body.milestoneIndex]),
    [[second, '0']],
  )
  world.partsOf[second][0].released = true

  // Those readings are paid: the first payer cannot pay for them again and can take it back.
  await assert.rejects(deposits.prepare(first, 'approve', 0), /Another deposit already paid/)
  const state = (await deposits.state(34, left))!
  assert.deepEqual(
    state.parts.map((part) => partStatus(part, state.seq)),
    ['covered', 'delivered', 'delivered', 'delivered'],
  )
  assert.deepEqual(
    leftOf(state).map(({ index }) => index),
    [0],
  )
  assert.equal((await deposits.prepare(first, 'dispute', 0)).signer, left)
  // Even an approval signed elsewhere is not collected.
  world.partsOf[first][0].approved = true
  world.asked.length = 0
  await deposits.relay(callTo(left, first))
  assert.deepEqual(world.asked, [])
  // The other parts stay open to whoever approves first.
  assert.equal((await deposits.prepare(first, 'approve', 1)).signer, left)
})
