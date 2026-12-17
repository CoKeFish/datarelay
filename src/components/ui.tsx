import { t, label as translate, numberText } from '../i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Copy, ExternalLink, Fuel, Globe2, Sun, Truck, X } from 'lucide-react'
import type { Feed } from '../engine'
import { shortDate, localizedValue as valueText } from '../format'
import { spotUrl, type WebField } from '../recipe'
import { isFreight, sources, type Reading } from '../sources'

export function badge(f: Feed) {
  return f.error ? 'Blocked' : f.paused ? 'Paused' : 'Active'
}
const problems = { changed: 'Page changed', blocked: 'Site blocked', unreachable: 'No answer' }
export function Status({ feed }: { feed: Feed }) {
  const state = badge(feed)
  const known = feed.problem && feed.problem !== 'request' ? problems[feed.problem] : undefined
  return (
    <span className={'status ' + state}>
      <i />
      {translate((state === 'Blocked' && known) || state)}
    </span>
  )
}
export function Mark({ k }: { k: Feed['key'] }) {
  return (
    <span className={'source-mark ' + k} aria-hidden="true">
      {k === 'web' ? (
        <Globe2 size={22} />
      ) : k === 'xlm' ? (
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.6" width="27">
          <path d="M5.5 16.5A10.5 10.5 0 0 1 22 7.4M26.5 15.5A10.5 10.5 0 0 1 10 24.6M1 19 31 4M1 28 31 13" />
        </svg>
      ) : k === 'eur' ? (
        <svg viewBox="0 0 32 32" width="31">
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d="M16 3l.55 1.55 1.75.1-1.37 1 .45 1.65L16 6.35l-1.38.95.45-1.65-1.37-1 1.75-.1Z"
              fill="#ffdb63"
              transform={'rotate(' + i * 30 + ' 16 16)'}
            />
          ))}
        </svg>
      ) : k === 'temp' ? (
        <Sun size={23} />
      ) : isFreight(k) ? (
        <Truck size={22} />
      ) : (
        <Fuel size={21} />
      )}
    </span>
  )
}
export function Val({ k, n, unit }: { k: Feed['key']; n: number; unit?: string }) {
  if (k === 'web')
    return (
      <span className="val json-value" title={numberText(n)}>
        {numberText(n)}
        {unit && <small>{unit}</small>}
      </span>
    )
  return (
    <span className="val">
      {k === 'xlm' || k === 'diesel' || k === 'gas' ? '$' : ''}
      {valueText(k, n)}
      {sources[k].unit === '%' ? '%' : k === 'temp' ? '°C' : ''}
      {k === 'eur' ? (
        <small> USD</small>
      ) : k === 'diesel' || k === 'gas' ? (
        <small> /gal</small>
      ) : null}
    </span>
  )
}
export function ModalBox({
  children,
  close,
  title,
}: {
  children: ReactNode
  close: () => void
  title: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label={t('Close')}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Evidence({ r, k, web }: { r: Reading; k: Feed['key']; web?: WebField }) {
  const info = web
    ? { url: web.url, org: new URL(web.url).hostname }
    : sources[k as Exclude<typeof k, 'web'>]
  return (
    <div className="evidence">
      <div className="between">
        <strong>{t('Source evidence')}</strong>
        <span className={'tag ' + (r.sample ? '' : 'teal')}>
          {t(r.sample ? 'Sample' : 'Web reading')}
        </span>
      </div>
      <a className="source-link" href={info.url} target="_blank" rel="noreferrer">
        {info.org} <ExternalLink size={13} />
      </a>
      <code>{r.evidence}</code>
      {web && r.spot && (
        <a className="source-link" href={spotUrl(web.url, r.spot)} target="_blank" rel="noreferrer">
          {t('See it highlighted on the page')} <ExternalLink size={13} />
        </a>
      )}
      {r.start && r.end && (
        <p>
          {t('Applies')} {shortDate(r.start)} – {shortDate(r.end)}
        </p>
      )}
      {r.sourceDate && (
        <p>
          {t('Source date ·')} {shortDate(r.sourceDate)}
        </p>
      )}
      {r.hash && (
        <details>
          <summary>{t('Evidence hash · SHA-256')}</summary>
          <code>{r.hash}</code>
        </details>
      )}
    </div>
  )
}
export function LocalId({ id }: { id: string }) {
  const [label, setLabel] = useState('Copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      setLabel('Copied')
    } catch {
      setLabel('Select ID manually')
    }
  }
  return (
    <div className="local-id between">
      <small>
        {t('Local oracle ID ·')} <code>{id}</code>
      </small>
      <button className="flat" onClick={copy}>
        <Copy />
        {translate(label)}
      </button>
    </div>
  )
}
