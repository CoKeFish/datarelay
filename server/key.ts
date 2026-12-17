import { Keypair } from '@stellar/stellar-sdk'
import { get, put } from '@vercel/blob'

const path = 'service-key-v1'
async function stored() {
  const found = await get(path, { access: 'private', useCache: false })
  return found?.stream ? new Response(found.stream).text() : null
}
/**
 * The Testnet key of the publishing service. The service makes it on its first start and
 * keeps it in private storage, so no person or build ever handles it.
 */
export async function serviceKey() {
  const saved = await stored()
  if (saved) return saved
  const secret = Keypair.random().secret()
  try {
    await put(path, secret, { access: 'private', allowOverwrite: false, contentType: 'text/plain' })
    return secret
  } catch (error) {
    // Two first starts can race. Only one write is accepted, and both must use it.
    const winner = await stored()
    if (winner) return winner
    throw error
  }
}
