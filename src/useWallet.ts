import { useState } from 'react'
import { readSession, type Session } from './session'

/** The passkey wallet of this browser. Its code loads only when someone signs in. */
export function useWallet() {
  const [who, setWho] = useState<Session | undefined>(readSession)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(work: () => Promise<Session>) {
    setBusy(true)
    setError('')
    try {
      setWho(await work())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The passkey could not be used.')
    } finally {
      setBusy(false)
    }
  }
  return {
    who,
    busy,
    error,
    signUp: (name: string) => run(async () => (await import('./wallet')).signUp(name)),
    signIn: () => run(async () => (await import('./wallet')).signIn()),
    signOut() {
      void import('./wallet').then((wallet) => wallet.signOut())
      setWho(undefined)
      setError('')
    },
  }
}
export type Wallet = ReturnType<typeof useWallet>
