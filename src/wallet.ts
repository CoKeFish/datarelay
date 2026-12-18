// A passkey wallet, for owning oracles. The passkey lives in the device and never leaves
// it. The wallet is a contract on Testnet: it signs only its consent to a call, and the
// DataRelay server pays the fee and submits. This module loads when someone signs in.
import { MercuryIndexer, PasskeyKit, SignerKey } from 'passkey-kit'
import { LocalStorageAdapter } from 'passkey-kit/storage'
import { xdr } from 'stellar-sdk-v16'
import { networkPassphrase, rpcUrl, walletWasmHash } from './chain'
import type { Feed } from './engine'
import { readSession as session, writeSession, type Session } from './session'
import { madeBy, wantedOf, type Creation, type Published } from './testnet'

let kit: PasskeyKit | undefined
function passkeys() {
  kit ??= new PasskeyKit({
    rpcUrl,
    networkPassphrase,
    walletWasmHash,
    storage: new LocalStorageAdapter(),
  })
  return kit
}
async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify(body),
  })
  const answer = await response.json()
  if (!response.ok) throw Error(answer.error ?? 'The service is unavailable.')
  return answer
}
const remember = (who: Session) => writeSession(who)!

/** Create a passkey and the wallet it controls. The server pays for the wallet. */
export async function signUp(name: string): Promise<Session> {
  const created = await passkeys().createWallet('DataRelay', name)
  const { hash } = await post<{ hash: string }>('wallet/deploy', { xdr: created.signedTx })
  await passkeys().confirmWalletCreation(created, hash)
  const { contractId } = await passkeys().connectWallet({ keyId: created.keyIdBase64 })
  return remember({ wallet: contractId, keyId: created.keyIdBase64, name })
}
/** Sign in with a passkey of this device, or of another one through the wallet index. */
export async function signIn(): Promise<Session> {
  const known = session()
  const indexer = MercuryIndexer.forNetwork({ rpc: passkeys().rpc }, networkPassphrase)
  const found = await passkeys().connectWallet({
    keyId: known?.keyId,
    getWalletCandidates: indexer
      ? (keyId) => indexer.findWallets(SignerKey.Secp256r1(keyId))
      : undefined,
  })
  return remember({ wallet: found.contractId, keyId: found.keyIdBase64, name: known?.name ?? '' })
}
export function signOut() {
  kit?.disconnect()
  writeSession()
}

/** Sign what the server prepared. The device asks for the passkey once for each entry. */
async function consent(auth: string[]) {
  if (!passkeys().contractId) await signIn()
  const signed: string[] = []
  for (const text of auth) {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(text, 'base64')
    signed.push((await passkeys().signAuthEntry(entry)).toXDR('base64'))
  }
  return signed
}

/**
 * Create oracles that the signed-in wallet owns. The server reads the sources and builds
 * the call, the passkey consents to it, and the server pays and submits. `asking` runs
 * right before the device asks for the passkey.
 */
export async function createOwned(
  members: Feed[],
  wallet: string,
  asking: () => void = () => {},
): Promise<Published[]> {
  type Prepared = { token?: string; auth?: string[]; created?: Creation }
  const prepared = await post<Prepared>('wallet/prepare', { wallet, ...wantedOf(members) })
  if (prepared.created) return madeBy(members, prepared.created)
  asking()
  const auth = await consent(prepared.auth ?? [])
  return madeBy(members, await post<Creation>('wallet/submit', { token: prepared.token, auth }))
}
