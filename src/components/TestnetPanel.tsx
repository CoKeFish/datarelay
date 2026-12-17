import { ArrowUpRight, RefreshCw, ShieldCheck } from 'lucide-react'
import { canPublish, isManaged, isPublished, offline, type Feed } from '../engine'
import { contractUrl, txUrl } from '../format'

function explain(feed: Feed) {
  if (offline) return 'Publishing needs the local server and a connection.'
  if (feed.readings[0].sample) return 'Samples stay local. Fetch a live reading to publish it.'
  if (!canPublish(feed)) return 'Resolve the pause or the blocked reading before publishing.'
  if (isManaged(feed))
    return 'The DataRelay service keeps this oracle updated, even after you close this page.'
  if (feed.chain) return 'Each accepted refresh is published while this page is open.'
  if (feed.group)
    return `Publishes the composite oracle "${feed.group.name}" as a whole. One number on Testnet then returns all its values together.`
  return 'Store the rule and this reading in the shared registry. A disposable test account kept in this browser owns it, with no wallet or real funds.'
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
          {current ? 'Published' : chain ? 'Update pending' : 'Local only'}
        </span>
      </div>
      {chain && (
        <p>
          {chain.group && `Composite #${chain.group} · `}Feed #{chain.id} · Sequence {chain.seq} ·{' '}
          <a href={contractUrl(chain.registry)} target="_blank" rel="noreferrer">
            Registry <ArrowUpRight size={13} />
          </a>
          {chain.tx && (
            <>
              {' · '}
              <a href={txUrl(chain.tx)} target="_blank" rel="noreferrer">
                Transaction <ArrowUpRight size={13} />
              </a>
            </>
          )}
        </p>
      )}
      <p className="hint">{explain(feed)}</p>
      {feed.chainError && (
        <div className="notice error" role="alert">
          {feed.chainError}
        </div>
      )}
      {!current && (
        <button className="wide" disabled={busy || offline || !canPublish(feed)} onClick={publish}>
          {busy ? <RefreshCw className="spin" /> : <ShieldCheck />}
          {busy
            ? 'Publishing…'
            : chain
              ? 'Publish this reading'
              : feed.group
                ? 'Publish composite to Testnet'
                : 'Publish to Testnet'}
        </button>
      )}
    </div>
  )
}
