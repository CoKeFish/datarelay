import { useState } from 'react'
import { ExternalLink, RefreshCw, ScanSearch } from 'lucide-react'
import { offline, type ChainState, type Feed } from '../engine'
import { stamp } from '../format'
import { numberText, t } from '../i18n'
import { confirmedValue, decimalsOf } from '../rule'
import {
  carrierRate,
  compareRate,
  directReading,
  supportsCheck,
  type CheckKey,
  type SourceValue,
} from '../source-check'
import { isFreight, sources } from '../sources'

type Result = {
  status: ReturnType<typeof compareRate>
  source: SourceValue
  published: SourceValue
  seq: string
  time: number
  manual: boolean
}

export function SourceCheck({ feed, date }: { feed: Feed; date?: string }) {
  const { chain, key } = feed
  if (offline || !chain || chain.seq === '0' || !supportsCheck(key) || feed.readings[0].sample)
    return null
  return (
    <Comparison
      key={JSON.stringify([chain.registry, chain.id, chain.version, chain.seq, key, date])}
      chain={chain}
      kind={key}
      date={date}
    />
  )
}

function Comparison({ chain, kind, date }: { chain: ChainState; kind: CheckKey; date?: string }) {
  const [state, setState] = useState<
    'idle' | 'loading' | 'unavailable' | 'invalid' | 'missing' | Result
  >('idle')
  const [text, setText] = useState('')
  const [paste, setPaste] = useState(false)
  const busy = state === 'loading'
  const source = sources[kind]
  const show = (r: SourceValue) =>
    numberText(r.value, decimalsOf(kind)) +
    ' ' +
    source.unit +
    (r.start ? ' · ' + r.start + ' – ' + r.end : '')

  async function verify(manual: boolean) {
    setState('loading')
    let checked: SourceValue
    try {
      checked = manual && isFreight(kind) ? carrierRate(kind, text) : await directReading(kind)
    } catch {
      setState(manual ? 'invalid' : 'unavailable')
      if (isFreight(kind)) setPaste(true)
      return
    }
    try {
      const { sourceObservation } = await import('../testnet')
      const reading = await sourceObservation(chain, kind, date)
      setState({
        status: compareRate(kind, checked, reading),
        source: checked,
        published: confirmedValue(reading, decimalsOf(kind)),
        seq: String(reading.seq),
        time: Date.now(),
        manual,
      })
    } catch {
      setState('missing')
    }
  }

  return (
    <div className="source-check">
      <button
        type="button"
        className="wide"
        onClick={() => {
          setPaste(false)
          void verify(false)
        }}
        disabled={busy}
      >
        {busy ? <RefreshCw className="spin" /> : <ScanSearch />}
        {busy ? t('Checking source…') : t('Verify source')}
      </button>
      <div role="status" aria-live="polite">
        {state === 'unavailable' && (
          <p>{t('Direct reading unavailable. The site may block browser requests.')}</p>
        )}
        {state === 'invalid' && (
          <p>{t('Paste one complete rate with the category and both dates.')}</p>
        )}
        {state === 'missing' && (
          <p>{t('Could not confirm a current Testnet reading for this rule and date.')}</p>
        )}
        {typeof state === 'object' && (
          <div className={state.status === 'match' ? 'notice' : 'notice error'}>
            <strong>
              {state.status === 'period'
                ? t('Different effective dates')
                : state.status === 'different'
                  ? t('Values differ')
                  : state.manual
                    ? t('Pasted text matches')
                    : t('Direct reading matches')}
            </strong>
            <div>
              {t('Feed #{id} · Sequence {seq}', { id: chain.id, seq: state.seq })} ·{' '}
              {stamp(state.time)}
            </div>
            <div>Testnet · {show(state.published)}</div>
            <div>
              {state.manual ? t('Pasted text') : source.org} · {show(state.source)}
            </div>
          </div>
        )}
      </div>
      {paste && (
        <div>
          <a href={source.url} target="_blank" rel="noreferrer">
            {source.org} <ExternalLink size={14} />
          </a>
          <label>
            {t('Copy the full rate from the carrier page. This check uses your text only.')}{' '}
            <small>
              {kind === 'container'
                ? 'CONTAINER SHIPMENTS … ODFL 705 TARIFF ONLY'
                : 'QUOTE FROM … LTL SHIPMENTS … %'}
            </small>
            <textarea
              rows={3}
              maxLength={5000}
              disabled={busy}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setState('idle')
              }}
            />
          </label>
          <button type="button" disabled={busy || !text.trim()} onClick={() => void verify(true)}>
            {t('Compare pasted text')}
          </button>
        </div>
      )}
    </div>
  )
}
