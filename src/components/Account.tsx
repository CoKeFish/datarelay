import { useState } from 'react'
import { ArrowUpRight, KeyRound, RefreshCw } from 'lucide-react'
import { contractUrl } from '../format'
import { label, t } from '../i18n'
import type { Wallet } from '../useWallet'
import { ModalBox } from './ui'

/** Sign in with a passkey to own oracles. Without it, every oracle is public. */
export function Account({ wallet, close }: { wallet: Wallet; close: () => void }) {
  const [name, setName] = useState('')
  const { who, busy, error } = wallet
  return (
    <ModalBox title={who ? t('Your wallet') : t('Sign in')} close={close}>
      {who ? (
        <>
          <p>
            {t(
              'This passkey wallet owns the oracles you create while signed in. On Stellar, only this passkey can authorize a change to them. This page does not offer changes yet.',
            )}
          </p>
          <a
            className="source-link"
            href={contractUrl(who.wallet)}
            target="_blank"
            rel="noreferrer"
          >
            {who.wallet.slice(0, 6)}…{who.wallet.slice(-6)} <ArrowUpRight size={14} />
          </a>
          <button className="wide" onClick={wallet.signOut}>
            {t('Sign out')}
          </button>
        </>
      ) : (
        <>
          <p>
            {t(
              'A passkey is kept by your device and unlocked with your fingerprint, face or PIN. It controls a wallet on Stellar Testnet that owns your oracles. There is no password and nothing to install.',
            )}
          </p>
          <label>
            {t('A name for this passkey')}
            <input
              maxLength={40}
              value={name}
              placeholder={t('For example, your name')}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {error && (
            <div className="notice error" role="alert">
              {label(error)}
            </div>
          )}
          <button
            className="primary wide"
            disabled={busy || !name.trim()}
            onClick={() => void wallet.signUp(name.trim())}
          >
            {busy ? <RefreshCw className="spin" /> : <KeyRound />}
            {t('Create a passkey')}
          </button>
          <button className="wide" disabled={busy} onClick={() => void wallet.signIn()}>
            {t('I already have one')}
          </button>
          <p className="hint">
            {t(
              'Without signing in you can still create oracles. They are public and DataRelay owns them.',
            )}
          </p>
        </>
      )}
    </ModalBox>
  )
}
