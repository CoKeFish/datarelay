import { t, label } from '../i18n'
import { ArrowUpRight, RefreshCw, ShieldCheck } from 'lucide-react'
import { canPublish, isManaged, isPublished, meta, offline, type Feed } from '../engine'
import { contractUrl, shortDate, stamp, txUrl } from '../format'
import { Val } from './ui'
import { SourceCheck } from './SourceCheck'

export function ConfirmedReading({ feed }: { feed: Feed }) {
  const { chain } = feed
  if (!chain || chain.confirmed === undefined) return null
  if (!chain.confirmed) return <p className="hint">{t('No current reading on Testnet')}</p>
  return (
    <div className="between">
      <small>
        {t('Last confirmed on Testnet')} · #{chain.seq}
        <br />
        {stamp(chain.observedAt)}
        {chain.confirmed.start && chain.confirmed.end && (
          <>
            <br />
            {t('Applies')} {shortDate(chain.confirmed.start)} – {shortDate(chain.confirmed.end)}
          </>
        )}
      </small>
      <Val k={feed.key} n={chain.confirmed.value} unit={meta(feed).unit} />
    </div>
  )
}

function explain(feed: Feed) {
  if (offline) return t('Publishing needs the local server and a connection.')
  if (feed.readings[0].sample) return t('Samples stay local. Fetch a live reading to publish it.')
  if (!canPublish(feed)) return t('Resolve the pause or the blocked reading before publishing.')
  if (feed.chain?.public)
    return t(
      'A public oracle. DataRelay owns it and keeps it updated, and any contract can read it.',
    )
  if (isManaged(feed))
    return t('The DataRelay service keeps this oracle updated, even after you close this page.')
  if (feed.chain)
    return t('While this page is open, it publishes changes and periodic confirmations.')
  if (feed.group)
    return t('Publish all values in “{name}” under one Testnet ID.', { name: feed.group.name })
  return t(
    'Store the rule and this reading in the shared registry. A disposable test account kept in this browser owns it, with no wallet or real funds.',
  )
}

export function TestnetPanel({
  feed,
  busy,
  publish,
}: {
  feed: Feed
  busy: boolean
  publish: () => void
}) {
  const { chain } = feed
  const current = isPublished(feed)
  return (
    <div className="evidence testnet-panel">
      <div className="between">
        <strong>Stellar Testnet</strong>
        <span className={'tag ' + (current ? 'teal' : '')}>
          {current ? t('Published') : chain ? t('Update pending') : t('Pending')}
        </span>
      </div>
      {chain && (
        <p>
          {chain.group && t('Group #{id}', { id: chain.group }) + ' · '}
          {t('Feed #{id} · Sequence {seq}', { id: chain.id, seq: chain.seq })} ·{' '}
          <a href={contractUrl(chain.registry)} target="_blank" rel="noreferrer">
            {t('Registry')} <ArrowUpRight size={13} />
          </a>
          {chain.tx && (
            <>
              {' · '}
              <a href={txUrl(chain.tx)} target="_blank" rel="noreferrer">
                {t('Transaction')} <ArrowUpRight size={13} />
              </a>
            </>
          )}
        </p>
      )}
      <ConfirmedReading feed={feed} />
      <SourceCheck feed={feed} />
      <p className="hint">{explain(feed)}</p>
      {feed.chainError && (
        <div className="notice error" role="alert">
          {label(feed.chainError)}
        </div>
      )}
      {!current && !isManaged(feed) && (
        <button className="wide" disabled={busy || offline || !canPublish(feed)} onClick={publish}>
          {busy ? <RefreshCw className="spin" /> : <ShieldCheck />}
          {busy
            ? t('Publishing…')
            : chain
              ? t('Publish this reading')
              : feed.group
                ? t('Publish group to Testnet')
                : t('Publish to Testnet')}
        </button>
      )}
    </div>
  )
}
