import { t, label as translate, numberText, label, explain } from '../i18n'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Copy,
  ExternalLink,
  Fuel,
  Globe2,
  Info,
  RefreshCw,
  ScanSearch,
  Sun,
  Truck,
  X,
} from 'lucide-react'
import { fromServer, serviceInfo, onChain, type Feed } from '../engine'
import { shortDate, localizedValue as valueText } from '../format'
import { spotUrl, type Spot, type WebField } from '../recipe'
import { isFreight, sources, type Reading } from '../sources'

/**
 * What a field means, behind a small symbol. It shows on hover and on focus, and a tap
 * keeps it open where there is no pointer to hover with.
 */
export function Help({ text, end }: { text: string; end?: boolean }) {
  const [open, setOpen] = useState(false)
  // Escape hides the note even while the pointer or the focus is still on the symbol.
  const [dismissed, setDismissed] = useState(false)
  const id = useId()
  const rest = () => {
    setOpen(false)
    setDismissed(false)
  }
  return (
    <span
      className={'help' + (end ? ' end' : '') + (dismissed ? ' off' : '')}
      onMouseLeave={() => setDismissed(false)}
    >
      <button
        type="button"
        aria-label={t('More information')}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => {
          setOpen(dismissed || !open)
          setDismissed(false)
        }}
        onBlur={rest}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || dismissed) return
          // Close the note, not the dialog around it.
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
          setDismissed(true)
        }}
      >
        <Info size={15} />
      </button>
      <span role="tooltip" id={id} className={open ? 'open' : undefined}>
        {text}
      </span>
    </span>
  )
}
/** What went wrong and, when it is known, what to try next. */
export function Problem({ text }: { text: string }) {
  const { what, next } = explain(text)
  return (
    <div className="notice error" role="alert">
      {next ? <strong>{what}</strong> : what}
      {next}
    </div>
  )
}
export function badge(f: Feed) {
  return f.error
    ? 'Blocked'
    : f.paused
      ? 'Paused'
      : !f.readings[0].sample && (!onChain(f) || f.chain?.confirmed === null)
        ? 'Pending'
        : 'Active'
}
const problems = {
  changed: 'Page changed',
  blocked: 'Site blocked',
  unreachable: 'No answer',
  disagreement: 'Sources disagree',
}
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
        {unit && <small>{unit === 'goals' ? t('goals') : unit}</small>}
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
  useLayoutEffect(() => {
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
type Picture = { image: string; marked: boolean; full?: string }
/** The page as the server's browser shows it, with the number framed. Asked on demand. */
function Whereabouts({ url, spot }: { url: string; spot: Spot }) {
  const [can, setCan] = useState(false)
  const [busy, setBusy] = useState(false)
  const [picture, setPicture] = useState<Picture>()
  const [error, setError] = useState('')
  useEffect(() => void serviceInfo().then((server) => setCan(Boolean(server.browser))), [])
  if (!can) return null
  async function show() {
    setBusy(true)
    setError('')
    try {
      const query = new URLSearchParams({ url, before: spot.before, text: spot.text })
      const taken = await fromServer<Picture>('picture?' + query, 100_000)
      // A separate address, so the picture can open at full size in another tab.
      const full = URL.createObjectURL(await (await fetch(taken.image)).blob())
      setPicture({ ...taken, full })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the page.')
    } finally {
      setBusy(false)
    }
  }
  if (picture)
    return (
      <figure className="shot">
        <a href={picture.full} target="_blank" rel="noreferrer">
          <img src={picture.image} alt={t('The page, with the number that was read framed')} />
        </a>
        <figcaption>
          {t(
            picture.marked
              ? 'The page as DataRelay opened it just now, with the number framed. Select it to enlarge.'
              : 'The page as DataRelay opened it just now. The number could not be framed.',
          )}
        </figcaption>
      </figure>
    )
  return (
    <>
      <button type="button" className="flat switch-api" disabled={busy} onClick={show}>
        {busy ? <RefreshCw className="spin" /> : <ScanSearch />}
        {t(busy ? 'Opening the page…' : 'Show where it is on the page')}
      </button>
      {error && <p role="alert">{label(error)}</p>}
    </>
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
      {web && r.spot && <Whereabouts key={r.time} url={web.url} spot={r.spot} />}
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
