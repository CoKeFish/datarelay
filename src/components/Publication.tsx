import { ArrowUpRight, Check, RefreshCw } from 'lucide-react'
import { isPublished, meta, type Feed } from '../engine'
import { displayName, txUrl } from '../format'
import { label, t } from '../i18n'
import { ModalBox, Val } from './ui'

type Props = {
  feeds: Feed[]
  busy: string[]
  retry: (feed: Feed) => void
  open: (feed: Feed) => void
  close: () => void
}

export function Publication({ feeds, busy, retry, open, close }: Props) {
  const running = feeds.some((f) => busy.includes(f.id))
  const pending = feeds.filter((f) => !isPublished(f))
  const group = feeds[0]?.group
  const batch = group && feeds.every((f) => !f.chain)
  const title = !pending.length
    ? t('Published on Stellar Testnet')
    : running
      ? t('Publishing to Stellar Testnet…')
      : t('Publication incomplete')
  const sharedTx =
    group && !pending.length && feeds.every((f) => f.chain?.tx === feeds[0].chain?.tx)
      ? feeds[0].chain?.tx
      : undefined
  return (
    <ModalBox title={title} close={close}>
      <div role="status" aria-label={title}>
        {group && (
          <strong>
            {group.name}
            {feeds[0].chain?.group && ' · #' + feeds[0].chain.group}
          </strong>
        )}
        {running && (
          <p className="hint">
            <RefreshCw className="spin" size={15} />{' '}
            {t('Keep this tab open until Stellar confirms the transaction.')}
          </p>
        )}
        {feeds.map((f) => (
          <div className="publication-item" key={f.id}>
            <div className="between">
              <strong>
                {displayName(f)}
                {f.chain && ' · #' + f.chain.id}
              </strong>
              <Val unit={meta(f).unit} k={f.key} n={f.readings[0].value} />
            </div>
            {isPublished(f) && f.chain && !sharedTx && (
              <a className="source-link" href={txUrl(f.chain.tx)} target="_blank" rel="noreferrer">
                {t('View transaction')} <ArrowUpRight size={15} />
              </a>
            )}
            {!isPublished(f) && !batch && (
              <small>{f.chain ? t('Registered · awaiting first reading') : t('Pending')}</small>
            )}
            {!running && !batch && !isPublished(f) && (
              <>
                {f.chainError && <p className="notice error">{label(f.chainError)}</p>}
                <button className="wide" onClick={() => retry(f)}>
                  {t('Retry publication')}
                </button>
              </>
            )}
          </div>
        ))}
        {sharedTx && (
          <a className="source-link" href={txUrl(sharedTx)} target="_blank" rel="noreferrer">
            {t('View transaction')} <ArrowUpRight size={15} />
          </a>
        )}
        {!running && batch && (
          <>
            {feeds[0].chainError && <p className="notice error">{label(feeds[0].chainError)}</p>}
            <button className="wide" onClick={() => retry(feeds[0])}>
              {t('Retry publication')}
            </button>
          </>
        )}
      </div>
      {!running && (
        <button
          className={pending.length ? 'wide' : 'wide primary'}
          onClick={() => (feeds.length === 1 ? open(feeds[0]) : close())}
        >
          {!pending.length && <Check />}
          {feeds.length === 1 ? t('View oracle') : t('My oracles')}
        </button>
      )}
    </ModalBox>
  )
}
