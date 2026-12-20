import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk'
import { rpcServer, walletWasmHash } from '../src/chain'
import { consentNeeded, deployWallet, sendSigned } from '../server/wallet'

/** What Testnet leaves when a registration names a number that another account just took. */
const numberTaken = {
  event: {
    body: {
      v0: {
        topics: [{ symbol: 'error' }, { error: { storage: 'exceeded_limit' } }],
        data: { string: 'trying to access contract data key outside of the footprint' },
      },
    },
  },
}
const payer = Keypair.random()
const deployer = Keypair.random()
const wallet = 'CCLEUK3KJA33ZSOJCCDGVA4NJASP23DBMCBUKWOK23MQDPRJASLCQLTY'
const other = 'CB5XF653C36LJJOD4R5ZNFEVEAZC7PNRRQXNKVK223BPEPWTVKXVSBK4'

const call = (name: string) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(other).toScAddress(),
        functionName: name,
        args: [],
      }),
    ),
    subInvocations: [],
  })
/** What a simulation asks an address to sign, or the same already signed. */
const entryFor = (
  address: string,
  name = 'install_feeds',
  signature: xdr.ScVal = xdr.ScVal.scvVoid(),
) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: 7n,
        signatureExpirationLedger: 100,
        signature,
      }),
    ),
    rootInvocation: call(name),
  })
const bySource = new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
  rootInvocation: call('install_feeds'),
})
const carrying = (operation: xdr.Operation) =>
  new TransactionBuilder(new Account(deployer.publicKey(), '1'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build()
    .toXDR()
const creation = (hash: string, auth: xdr.SorobanAuthorizationEntry[]) =>
  carrying(
    Operation.createCustomContract({
      address: new Address(deployer.publicKey()),
      wasmHash: Buffer.from(hash, 'hex'),
      salt: Buffer.alloc(32, 1),
      constructorArgs: [],
      auth,
    }),
  )

test('a wallet is asked to sign only what a call needs from it', () => {
  const asked = consentNeeded([entryFor(wallet)], wallet)
  assert.equal(asked.length, 1)
  assert.equal(typeof asked[0], 'string')
  // No consent needed, consent of someone else, or consent of this server: not the wallet's call.
  assert.throws(() => consentNeeded([], wallet), /cannot give/)
  assert.throws(() => consentNeeded([entryFor(other)], wallet), /cannot give/)
  assert.throws(() => consentNeeded([entryFor(wallet), bySource], wallet), /cannot give/)
})

test('what a wallet signed is sent only for the same call and the same wallet', async () => {
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(other).toScAddress(),
      functionName: 'install_feeds',
      args: [],
    }),
  )
  const asked = consentNeeded([entryFor(wallet)], wallet)
  const signedFor = (entry: xdr.SorobanAuthorizationEntry) => [entry.toXDR('base64')]
  const send = (signed: string[]) => sendSigned(payer, func, asked, signed, wallet)
  await assert.rejects(send([]), /Sign every part/)
  await assert.rejects(send(signedFor(entryFor(wallet, 'pause_feed'))), /another request/)
  await assert.rejects(send(signedFor(entryFor(other))), /another request/)
  await assert.rejects(send(signedFor(bySource)), /another request/)
})

test('this server pays only for the creation of a passkey wallet', async () => {
  const consent = [entryFor(deployer.publicKey(), 'x')]
  const payment = carrying(
    Operation.payment({ destination: payer.publicKey(), asset: Asset.native(), amount: '1' }),
  )
  await assert.rejects(deployWallet(payer, payment), /not the creation of a wallet/)
  const otherCode = creation('ab'.repeat(32), consent)
  await assert.rejects(deployWallet(payer, otherCode), /Only a passkey wallet/)
  // The right code, but a consent that this server would be giving itself.
  await assert.rejects(
    deployWallet(payer, creation(walletWasmHash, [bySource])),
    /cannot be created/,
  )
  const ours = [entryFor(payer.publicKey(), 'x')]
  await assert.rejects(deployWallet(payer, creation(walletWasmHash, ours)), /cannot be created/)
})

test('wallet deployment stops before signing when the simulated fee exceeds the cap', async (t) => {
  const sign = t.mock.fn()
  t.mock.method(rpcServer, 'getAccount', async () => new Account(payer.publicKey(), '1'))
  t.mock.method(rpcServer, 'prepareTransaction', async () => ({ fee: '30000001', sign }))
  const send = t.mock.method(rpcServer, 'sendTransaction', async () => {
    throw Error('Unexpected submission')
  })
  const carried = creation(walletWasmHash, [entryFor(deployer.publicKey())])
  await assert.rejects(deployWallet(payer, carried), /costs more than this server pays/)
  assert.equal(sign.mock.callCount(), 0)
  assert.equal(send.mock.callCount(), 0)
})

test('a signed creation is sent again with the same signature when its number is taken', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(rpcServer, 'getAccount', async () => new Account(payer.publicKey(), '1'))
  const built: string[][] = []
  t.mock.method(rpcServer, 'prepareTransaction', async (tx: Transaction) => {
    const [op] = tx.operations as Operation.InvokeHostFunction[]
    built.push((op.auth ?? []).map((entry) => entry.toXDR('base64')))
    return { fee: '1', sign() {} }
  })
  const hashes = ['a'.repeat(64), 'b'.repeat(64)]
  let sent = 0
  t.mock.method(rpcServer, 'sendTransaction', async () => ({
    status: 'PENDING',
    hash: hashes[sent++],
  }))
  const lost = { status: 'FAILED', diagnosticEventsXdr: [numberTaken] }
  const done = { status: 'SUCCESS', returnValue: xdr.ScVal.scvU32(222) }
  t.mock.method(rpcServer, 'getTransaction', async (hash: string) =>
    hash === hashes[0] ? lost : done,
  )
  const signed = entryFor(wallet, 'install_feeds', xdr.ScVal.scvU32(1)).toXDR('base64')
  const asked = entryFor(wallet).toXDR('base64')
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(other).toScAddress(),
      functionName: 'install_feeds',
      args: [],
    }),
  )
  const { hash, result } = await sendSigned(payer, func, [asked], [signed], wallet)
  assert.equal(hash, hashes[1])
  assert.equal(result, 222)
  assert.deepEqual(built, [[signed], [signed]])
})
