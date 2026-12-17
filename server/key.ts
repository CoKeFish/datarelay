import { Keypair } from '@stellar/stellar-sdk'

/** Private storage for one secret. `create` must fail when the secret already exists. */
export type KeyStore = {
  read: () => Promise<string | null>
  create: (secret: string) => Promise<unknown>
}
/**
 * The Testnet key of the publishing service. The service makes it on its first start and
 * keeps it in private storage, so no person or build ever handles it.
 */
export async function serviceKey(store: KeyStore) {
  const saved = await store.read()
  if (saved) return saved
  const secret = Keypair.random().secret()
  try {
    await store.create(secret)
    return secret
  } catch (error) {
    // Two first starts can race. Only one write is accepted, and both must use it.
    const winner = await store.read()
    if (winner) return winner
    throw error
  }
}
