import { strict as assert } from 'node:assert'
import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  contract,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk'

export const passphrase = Networks.TESTNET
const endpoint = 'https://soroban-testnet.stellar.org'
const network = ['--rpc-url', endpoint, '--network-passphrase', passphrase]
const config = join(homedir(), '.config', 'datarelay-testnet')
export const server = new rpc.Server(endpoint, { timeout: 25000 })
export const token = Asset.native().contractId(passphrase)
export const sha = (value) => createHash('sha256').update(value).digest('hex')
export const hex = (value) => Buffer.from(value).toString('hex')
export const stringify = (value) =>
  JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n'
export function save(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, stringify(data), { flag: 'wx' })
  renameSync(tmp, path)
}

function cli(args, input) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('STELLAR_')),
  )
  const r = spawnSync('stellar', [...args, '--config-dir', config], {
    input,
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  })
  if (r.status !== 0)
    throw Error(
      'Stellar CLI ' +
        args.slice(0, 2).join(' ') +
        ' failed. ' +
        (r.error?.message ?? r.stderr.trim().slice(-350)),
    )
  return r.stdout.trim()
}

export async function fund(address) {
  try {
    await server.getAccount(address)
    return
  } catch (err) {
    if (
      err.name !== 'NotFoundError' &&
      err.code !== 404 &&
      !err.message?.includes('Account not found')
    )
      throw err
  }
  const r = await fetch('https://friendbot.stellar.org/?addr=' + address, {
    signal: AbortSignal.timeout(45000),
  })
  if (!r.ok) throw Error('Friendbot returned HTTP ' + r.status)
  for (let i = 0; i < 25; i++) {
    try {
      await server.getAccount(address)
      return
    } catch {
      await wait(1000)
    }
  }
  throw Error('Friendbot funding not yet confirmed. Retry setup.')
}
export async function identity(role, create = false) {
  assert(['owner', 'publisher'].includes(role))
  const name = 'datarelay-test-' + role + '-v1'
  if (create && !existsSync(join(config, 'identity', name + '.toml'))) {
    mkdirSync(config, { recursive: true })
    cli(['keys', 'generate', name, '--secure-store', ...network])
  }
  const address = cli(['keys', 'public-key', name])
  const publicKey = Keypair.fromPublicKey(address)
  if (create) await fund(address)
  return {
    address,
    sign(tx) {
      const raw = cli(['tx', 'sign', '--sign-with-key', name, ...network], tx.toXDR())
      const signed = TransactionBuilder.fromXDR(raw, passphrase)
      assert.equal(hex(tx.hash()), hex(signed.hash()))
      assert.equal(signed.signatures.length, 1)
      assert(publicKey.verify(tx.hash(), signed.signatures[0].signature), 'Signer mismatch')
      return signed
    },
  }
}

export function instance(
  project,
  name,
  owner,
  directory = 'contracts/target/wasm32v1-none/release',
) {
  // Bump the version when the contracts change, so a project gets new addresses.
  const salt = sha('datarelay:v3:' + project + ':' + name)
  const id = cli(['contract', 'id', 'wasm', '--salt', salt, '--source-account', owner, ...network])
  const wasm = readFileSync(join(directory, 'datarelay_' + name + '.wasm'))
  const spec = contract.Spec.fromWasm(wasm)
  const client = new Contract(id)
  return {
    id,
    name,
    wasm,
    hash: sha(wasm),
    spec,
    salt,
    call: (fn, args = {}) => client.call(fn, ...spec.funcArgsToScVals(fn, args)),
  }
}
/** A disposable account that only exists while this process runs. */
export function memorySigner() {
  const keypair = Keypair.random()
  return {
    address: keypair.publicKey(),
    sign(tx) {
      tx.sign(keypair)
      return tx
    },
  }
}
const build = (source, op) =>
  new TransactionBuilder(source, { fee: '1000', networkPassphrase: passphrase })
    .addOperation(op)
    .setTimeout(180)
    .build()

export const simulate = (address, op) =>
  server.simulateTransaction(build(new Account(address, '0'), op))

export async function query(owner, op) {
  const sim = await simulate(owner, op)
  if (rpc.Api.isSimulationError(sim)) throw Error(sim.error)
  if (sim.result.auth?.length) throw Error('Read unexpectedly requires authorization.')
  return scValToNative(sim.result.retval)
}
/** Wait for a transaction to be included in a ledger, whatever its outcome. */
async function confirmed(signed, label) {
  const hash = hex(signed.hash())
  console.log('Submitting', label, hash)
  const sent = await server.sendTransaction(signed)
  assert(
    ['PENDING', 'DUPLICATE'].includes(sent.status),
    label + ' failed to submit: ' + sent.status,
  )
  for (let i = 0; i < 50; i++) {
    await wait(1200)
    // The transaction is already sent. A dropped connection must not lose its outcome.
    const result = await server.getTransaction(hash).catch(() => null)
    if (result && result.status !== 'NOT_FOUND') return { hash, result }
  }
  throw Error(
    'Unconfirmed ' + label + ' transaction ' + hash + '. Check the transaction before retrying.',
  )
}
export async function submit(signer, op, label, record) {
  const source = await server.getAccount(signer.address)
  const prepared = await server.prepareTransaction(build(source, op))
  // Creating a contract pays a month of storage for its code, about 30 test XLM.
  assert(BigInt(prepared.fee) <= 1000000000n, 'Testnet fee exceeds 100 XLM')
  const { hash, result } = await confirmed(signer.sign(prepared), label)
  assert.equal(result.status, 'SUCCESS', label + ' failed: ' + hash)
  record({ label, hash, ledger: result.ledger })
  return scValToNative(result.returnValue)
}
/**
 * Put a call that the contract rejects on the ledger, so the refusal is public.
 * It reuses the budget of an accepted simulation because this one cannot simulate.
 */
export async function submitRejected(signer, op, accepted, label, record) {
  const source = await server.getAccount(signer.address)
  const tx = rpc.assembleTransaction(build(source, op), accepted).build()
  const { hash, result } = await confirmed(signer.sign(tx), label)
  assert.equal(result.status, 'FAILED', label + ' should fail: ' + hash)
  record({ label, hash, ledger: result.ledger, contractError: contractError(result) })
}
/** Read the contract error code from the diagnostics of a failed transaction. */
export function contractError(result) {
  const failed = result.diagnosticEventsXdr?.find(
    (d) => scValToNative(d.event.body.value.topics[0]) === 'host_fn_failed',
  )
  const error = failed && scValToNative(failed.event.body.value.topics[1])
  assert.equal(error?.type, 'contract', 'Expected a contract error')
  return error.code
}
export async function assertTestnet() {
  const network = await server.getNetwork()
  assert.equal(network.passphrase, passphrase)
  return network
}
/** A capture can be a few seconds ahead of the last closed ledger. */
export async function ledgerReaches(seconds) {
  for (let i = 0; i < 20; i++) {
    if (Number((await server.getLatestLedger()).closeTime) >= seconds) return
    await wait(1000)
  }
}
async function optional(load) {
  try {
    return await load()
  } catch (error) {
    if (error.code === 404) return null
    throw error
  }
}
export async function install(file, owner, args, deploy, record) {
  const { name, hash, wasm, id, salt, spec } = file
  const existing = await optional(() => server.getContractInstance(id))
  if (!existing) {
    assert(deploy, 'Missing instance ' + id + '. Run oracle:deploy.')
    const uploaded = await optional(() => server.getContractWasmByHash(hash, 'hex'))
    if (!uploaded) {
      const code = await submit(
        owner,
        Operation.uploadContractWasm({ wasm }),
        name + 'Upload',
        record,
      )
      assert.equal(hex(code), hash)
    } else assert.equal(sha(uploaded), hash)
    const op = Operation.createCustomContract({
      address: new Address(owner.address),
      wasmHash: Buffer.from(hash, 'hex'),
      salt: Buffer.from(salt, 'hex'),
      constructorArgs: spec.funcArgsToScVals('__constructor', args),
    })
    const actual = await submit(owner, op, name + 'Deploy', record)
    assert.equal(actual, id, 'Contract ID differs from derived address')
  }
  const installed = await server.getContractWasmByContractId(id)
  assert.equal(
    sha(installed),
    deploy ? hash : (file.publishedHash ?? hash),
    'Unexpected WASM at ' + id + '. Use a new project for different code.',
  )
  console.log(name, existing ? 'reused' : 'deployed', id)
}
