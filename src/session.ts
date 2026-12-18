// Who is signed in on this browser. It names a passkey wallet and holds no secret: the
// passkey itself never leaves the device.
const saved = 'datarelay-wallet-v1'
export type Session = { wallet: string; keyId: string; name: string }

export function readSession(): Session | undefined {
  try {
    return JSON.parse(localStorage.getItem(saved) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}
export function writeSession(session?: Session) {
  if (session) localStorage.setItem(saved, JSON.stringify(session))
  else localStorage.removeItem(saved)
  return session
}
