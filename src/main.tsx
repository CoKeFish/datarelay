import { useEffect, useEffectEvent, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  FlaskConical,
  Info,
  Layers3,
  Link2,
  Plus,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { apiExample } from './api'
import { ActivityLog } from './components/ActivityLog'
import { Builder } from './components/Builder'
import { Confirm } from './components/Confirm'
import { Docs } from './components/Docs'
import { OracleDetail } from './components/OracleDetail'
import { OracleTable } from './components/OracleTable'
import { Playground } from './components/Playground'
import { Proof } from './components/Proof'
import { ModalBox } from './components/ui'
import { offline, type Feed } from './engine'
import { Globe } from './Globe'
import { Landing } from './Landing'
import { Brand } from './Relay'
import { EIA, ODFL } from './sources'
import { useWorkspace } from './useWorkspace'
import './style.css'
import './brand.css'

type Page = 'Overview' | 'Oracles' | 'Activity' | 'Playground'
type Modal = 'new' | 'detail' | 'docs' | 'delete' | 'reset' | 'proof' | null
const links = [
  ['Oracles', Layers3],
  ['Activity', Activity],
  ['Playground', FlaskConical],
] as const

const routes: Record<Page, string> = {
  Overview: '#overview',
  Oracles: '#oracles',
  Activity: '#activity',
  Playground: '#playground',
}
function currentPage(): Page {
  return (Object.keys(routes) as Page[]).find((key) => location.hash === routes[key]) ?? 'Overview'
}
/** Keeps the page in the address bar, so back, forward and bookmarks work. */
function usePage(onLeave: () => void) {
  const [page, setPage] = useState<Page>(currentPage)
  const leave = useEffectEvent(onLeave)
  useEffect(() => {
    const navigate = () => {
      leave()
      setPage(currentPage())
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [])
  function go(next: Page) {
    if (location.hash !== routes[next]) history.pushState(null, '', routes[next])
    setPage(next)
    window.scrollTo(0, 0)
  }
  return [page, go] as const
}

/** Current time, refreshed often enough for relative times and expiry checks. */
function useNow(milliseconds: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), milliseconds)
    return () => clearInterval(timer)
  }, [milliseconds])
  return now
}

function App() {
  const workspace = useWorkspace()
  const { data, busy, temporary } = workspace
  const now = useNow(10000)
  const [modal, show] = useState<Modal>(null)
  const [page, go] = usePage(() => show(null))
  const [id, select] = useState('')
  const [url, setUrl] = useState('')
  const [toast, message] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => message(''), 3000)
    return () => clearTimeout(timer)
  }, [toast])

  const current = data.feeds.find((f) => f.id === id)
  const close = () => show(null)
  const start = (value: string) => {
    setUrl(value)
    show('new')
  }
  const details = (f: Feed) => {
    select(f.id)
    show('detail')
  }
  function add(feeds: Feed[]) {
    workspace.add(feeds)
    setUrl('')
    go('Oracles')
    if (feeds.length === 1) return details(feeds[0])
    close()
    message(feeds.length + ' oracles created')
  }

  return (
    <>
      {page === 'Overview' ? (
        <Landing
          launch={() => go('Oracles')}
          demo={() => go('Playground')}
          create={start}
          docs={() => show('docs')}
          proof={() => show('proof')}
        />
      ) : (
        <>
          <header>
            <div className="wrap bar">
              <button className="logo" aria-label="DataRelay home" onClick={() => go('Overview')}>
                <Brand size={34} />
                DataRelay
              </button>
              <nav>
                {links.map(([label, Icon]) => (
                  <button
                    key={label}
                    aria-current={page === label ? 'page' : undefined}
                    onClick={() => go(label)}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </nav>
              <div className="right">
                <button className="flat" onClick={() => show('docs')}>
                  <BookOpen />
                  Docs
                </button>
                <span className="environment">
                  <i />
                  {offline ? 'Offline' : 'Local sandbox'}
                </span>
                <span className="avatar" title="Equipo Dinamita">
                  ED
                </span>
              </div>
            </div>
          </header>
          <main className="wrap">
            {temporary && (
              <div className="notice error">
                Browser storage is unavailable. Changes may be lost on reload.
              </div>
            )}
            {page === 'Oracles' ? (
              <>
                <section className="hero">
                  <Globe compact />
                  <div className="hero-text">
                    <h1>
                      Turn web data into oracles<span>.</span>
                    </h1>
                    <p>Bring web pages and public APIs to Stellar without writing code.</p>
                    <form
                      className="url"
                      onSubmit={(e) => {
                        e.preventDefault()
                        start(url)
                      }}
                    >
                      <Link2 size={21} />
                      <input
                        aria-label="Source URL"
                        placeholder="Paste a URL..."
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                      />
                      <button className="primary">
                        <Plus size={18} />
                        Create oracle
                      </button>
                    </form>
                    <div className="examples">
                      <span>Try a source</span>
                      <button onClick={() => start(ODFL)}>
                        Freight rates
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(EIA)}>
                        Fuel prices
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(apiExample)}>
                        JSON API
                        <ArrowUpRight />
                      </button>
                    </div>
                  </div>
                </section>
                <OracleTable feeds={data.feeds} busy={busy} now={now} open={details} />
                <footer>
                  <Info />
                  Initial values and trends are examples.{' '}
                  <button className="flat" onClick={() => show('docs')}>
                    How it works <ArrowUpRight />
                  </button>
                  <button className="flat proof-btn" onClick={() => show('proof')}>
                    <ShieldCheck />
                    Testnet proof
                  </button>
                </footer>
              </>
            ) : page === 'Activity' ? (
              <>
                <h1>Activity</h1>
                <p>Recent checks, publications and payments from this browser.</p>
                <ActivityLog logs={data.logs} />
              </>
            ) : (
              <>
                <h1>Playground</h1>
                <p>Test how a freight payment responds to a published fuel surcharge.</p>
                <Playground
                  workspace={workspace}
                  now={now}
                  id={id}
                  openCreate={() => start(ODFL)}
                  viewProof={() => show('proof')}
                />
              </>
            )}
          </main>
        </>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {modal === 'new' && (
        <ModalBox title="Create oracle" close={close}>
          <Builder initial={url} add={add} />
        </ModalBox>
      )}
      {modal === 'proof' && (
        <ModalBox title="Testnet proof" close={close}>
          <Proof />
        </ModalBox>
      )}
      {modal === 'docs' && (
        <ModalBox title="About DataRelay" close={close}>
          <Docs />
          <button className="wide" onClick={() => show('reset')}>
            <RotateCcw />
            Reset sandbox
          </button>
        </ModalBox>
      )}
      {modal === 'reset' && (
        <Confirm
          title="Reset sandbox?"
          text="Replace your local oracles, history and payment records with the five examples? Anything already published stays on Testnet."
          action="Reset sandbox"
          cancel={close}
          confirm={() => {
            workspace.reset()
            select('')
            go('Oracles')
            setUrl('')
            close()
            message('Samples restored')
          }}
        />
      )}
      {modal === 'delete' && current && (
        <Confirm
          title="Delete oracle?"
          text={`Remove ${current.name} and its readings from this browser? Activity, payment records and published readings will remain.`}
          action="Delete oracle"
          cancel={() => show('detail')}
          confirm={() => {
            workspace.remove(current)
            close()
            message('Oracle deleted')
          }}
        />
      )}
      {modal === 'detail' && current && (
        <OracleDetail
          feed={current}
          busy={busy.includes(id)}
          close={close}
          remove={() => show('delete')}
          togglePause={() => workspace.togglePause(current)}
          refresh={() => workspace.refresh(current, !offline)}
          publish={() => workspace.publish(current)}
          test={() => {
            go('Playground')
            close()
          }}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
