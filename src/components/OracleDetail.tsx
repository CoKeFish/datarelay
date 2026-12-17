import { ArrowRight, FlaskConical, Pause, Play, RefreshCw, Trash2 } from 'lucide-react'
import { meta, offline, type Feed } from '../engine'
import { stamp } from '../format'
import { Chart } from '../Relay'
import { intervalName, isFreight } from '../sources'
import { makeTemplate } from '../template'
import { DownloadTemplate } from './Proof'
import { TestnetPanel } from './TestnetPanel'
import { Evidence, LocalId, ModalBox, Status, Val } from './ui'

type Props = {
  feed: Feed
  busy: boolean
  close: () => void
  remove: () => void
  togglePause: () => void
  refresh: () => void
  publish: () => void
  test: () => void
}
function refreshLabel(feed: Feed, busy: boolean) {
  if (busy) return 'Checking…'
  if (offline) return 'Replay sample'
  return feed.readings[0].sample ? 'Fetch live' : 'Refresh'
}

export function OracleDetail({
  feed,
  busy,
  close,
  remove,
  togglePause,
  refresh,
  publish,
  test,
}: Props) {
  const reading = feed.readings[0]
  const info = meta(feed)
  return (
    <ModalBox title={feed.name} close={close}>
      <div className="between">
        <Status feed={feed} />
        <small>
          Every {intervalName(feed.interval)} · {stamp(reading.time)}
        </small>
      </div>
      <div className="metric">
        <div className="small-title">{feed.error ? 'Last accepted value' : info.field}</div>
        <Val unit={info.unit} k={feed.key} n={reading.value} />
        {feed.points.length > 1 && (
          <>
            <Chart points={feed.points} color={info.color} large />
            <small>
              {reading.sample ? 'Illustrative trend' : feed.points.length + ' recent readings'}
            </small>
          </>
        )}
      </div>
      {feed.error && (
        <div className="notice error" role="alert">
          {feed.error}
        </div>
      )}
      <Evidence web={feed.web} k={feed.key} r={reading} />
      <TestnetPanel feed={feed} busy={busy} publish={publish} />
      <LocalId key={feed.id} id={feed.id} />
      {feed.key !== 'web' && (
        <details className="template-details">
          <summary>Deploy a separate registry</summary>
          <p className="hint">
            Export this preset with default limits to install your own contracts from the CLI.
          </p>
          <DownloadTemplate template={makeTemplate('oracle-' + feed.key, [feed.key])} />
        </details>
      )}
      <div className="actions">
        <button
          aria-label="Delete oracle"
          className="icon-btn red"
          disabled={busy}
          onClick={remove}
        >
          <Trash2 />
        </button>
        <button disabled={busy} onClick={togglePause}>
          {feed.paused ? <Play /> : <Pause />}
          {feed.paused ? 'Resume' : 'Pause'}
        </button>
        <button className="primary" disabled={feed.paused || busy} onClick={refresh}>
          <RefreshCw className={busy ? 'spin' : ''} />
          {refreshLabel(feed, busy)}
        </button>
      </div>
      {isFreight(feed.key) && (
        <button className="wide" onClick={test}>
          <FlaskConical />
          Test in Playground
          <ArrowRight />
        </button>
      )}
    </ModalBox>
  )
}
