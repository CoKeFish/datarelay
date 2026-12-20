import { t, label } from '../i18n'
import { ArrowRight, FlaskConical, Pause, Play, RefreshCw, ScanSearch, Trash2 } from 'lucide-react'
import { meta, offline, onChain, type Feed } from '../engine'
import { registryId } from '../chain'
import { stamp, displayName } from '../format'
import { Chart } from '../Relay'
import { intervalName, isFreight } from '../sources'
import { makeTemplate } from '../template'
import { DownloadTemplate } from './Proof'
import { TestnetPanel } from './TestnetPanel'
import { Evidence, LocalId, ModalBox, Problem, Status, Val } from './ui'

type Props = {
  feed: Feed
  busy: boolean
  close: () => void
  remove: () => void
  togglePause: () => void
  refresh: () => void
  publish: () => void
  /** Write a new recipe for a page that no longer matches the old one. */
  repair: () => void
  test: () => void
  studio: (id: string) => void
}
function refreshLabel(feed: Feed, busy: boolean) {
  if (busy) return t('Checking…')
  if (offline) return t('Replay sample')
  return feed.readings[0].sample ? t('Fetch live') : t('Refresh')
}

export function OracleDetail({
  feed,
  busy,
  close,
  remove,
  togglePause,
  refresh,
  publish,
  repair,
  test,
  studio,
}: Props) {
  const reading = feed.readings[0]
  const info = meta(feed)
  return (
    <ModalBox title={displayName(feed)} close={close}>
      <div className="between">
        <Status feed={feed} />
        <small>
          {t('Every')} {intervalName(feed.interval)} · {stamp(reading.time)}
        </small>
      </div>
      <div className="metric">
        <div className="small-title">
          {feed.error ? t('Last accepted value') : feed.web ? info.field : label(info.field)}
        </div>
        <Val unit={info.unit} k={feed.key} n={reading.value} />
        {feed.points.length > 1 && (
          <>
            <Chart points={feed.points} color={info.color} large />
            <small>
              {reading.sample
                ? t('Illustrative trend')
                : t('{n} recent readings', { n: feed.points.length })}
            </small>
          </>
        )}
      </div>
      {feed.error && <Problem text={feed.error} />}
      {feed.problem === 'changed' && feed.web && (
        <>
          <p className="hint">
            {t(
              'The page no longer has the number where the recipe looks, so nothing is published. Finding it again creates a new oracle. This one keeps its history.',
            )}
          </p>
          <button className="wide" onClick={repair}>
            <ScanSearch />
            {t('Find the number again')}
          </button>
        </>
      )}
      <Evidence web={feed.web} k={feed.key} r={reading} />
      <TestnetPanel feed={feed} busy={busy} publish={publish} />
      {!offline && feed.chain?.registry === registryId && (
        <button className="wide flat" onClick={() => studio(feed.chain!.id)}>
          {t('Advanced settings')} · Oracle Studio <ArrowRight />
        </button>
      )}
      {isFreight(feed.key) && (offline || onChain(feed)) && (
        <button className="wide" onClick={test}>
          <FlaskConical />
          {offline ? t('Test in Playground') : t('Payments')}
          <ArrowRight />
        </button>
      )}
      <div className="actions">
        <button
          aria-label={t('Delete oracle')}
          className="icon-btn red"
          disabled={busy}
          onClick={remove}
        >
          <Trash2 />
        </button>
        <button disabled={busy} onClick={togglePause}>
          {feed.paused ? <Play /> : <Pause />}
          {feed.paused ? t('Resume') : t('Pause')}
        </button>
        <button className="primary" disabled={feed.paused || busy} onClick={refresh}>
          <RefreshCw className={busy ? 'spin' : ''} />
          {refreshLabel(feed, busy)}
        </button>
      </div>
      <details className="flow-more">
        <summary>{t('Technical details')}</summary>
        <LocalId key={feed.id} id={feed.id} />
        {feed.key !== 'web' && (
          <details className="template-details">
            <summary>{t('Deploy a separate registry')}</summary>
            <p className="hint">
              {t(
                'Export this preset with default limits to install your own contracts from the CLI.',
              )}
            </p>
            <DownloadTemplate template={makeTemplate('oracle-' + feed.key, [feed.key])} />
          </details>
        )}
      </details>
    </ModalBox>
  )
}
