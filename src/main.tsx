import { t, getLanguage, subscribe, locales } from './i18n'
import { LanguagePicker } from './components/LanguagePicker'
import { displayName } from './format'
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Compass,
  FlaskConical,
  Info,
  KeyRound,
  Layers3,
  Link2,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { Account } from './components/Account'
import { ActivityLog } from './components/ActivityLog'
import { Publication } from './components/Publication'
import { Builder } from './components/Builder'
import { Confirm } from './components/Confirm'
import { Directory } from './components/Directory'
import { Docs } from './components/Docs'
import { OracleDetail } from './components/OracleDetail'
import { Studio } from './components/Studio'
import { studioHash } from './studio'
import { OracleTable } from './components/OracleTable'
import { Playground } from './components/Playground'
import { Proof } from './components/Proof'
import { ModalBox } from './components/ui'
import { offline, serviceInfo, type Feed } from './engine'
import courier from './courier.png'
import { Landing } from './Landing'
import { Brand } from './Relay'
import { examplePages, ODFL } from './sources'
import { useWallet } from './useWallet'
import { useWorkspace } from './useWorkspace'
import './style.css'
import './brand.css'
import './studio.css'

type Page = 'Overview' | 'Oracles' | 'Explore' | 'Activity' | 'Playground' | 'Oracle Studio'
type Modal =
  'publication' | 'new' | 'detail' | 'docs' | 'delete' | 'reset' | 'proof' | 'account' | null
const links = [
  ['Oracles', Layers3],
  ['Explore', Compass],
  ['Activity', Activity],
  ['Playground', FlaskConical],
  ['Oracle Studio', SlidersHorizontal],
] as const

const routes: Record<Page, string> = {
  Overview: '#overview',
  Oracles: '#oracles',
  Explore: '#explore',
  Activity: '#activity',
  Playground: '#playground',
  'Oracle Studio': '#studio',
}
function currentPage(): Page {
  if (!offline && location.hash.startsWith('#studio?')) return 'Oracle Studio'
  if (offline && location.hash === '#studio') return 'Oracles'
  return (Object.keys(routes) as Page[]).find((key) => location.hash === routes[key]) ?? 'Overview'
}
/** Keeps the page in the address bar, so back, forward and bookmarks work. */
function usePage(onLeave: () => void) {
  const [page, setPage] = useState<Page>(currentPage)
  const [navigation, setNavigation] = useState(0)
  const leave = useEffectEvent(onLeave)
  useEffect(() => {
    const navigate = () => {
      leave()
      // Reload a shared policy even when both history entries point to Studio.
      setNavigation((n) => n + 1)
      setPage(currentPage())
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [])
  function go(next: Page) {
    if (next !== page && location.hash !== routes[next]) history.pushState(null, '', routes[next])
    setPage(next)
    window.scrollTo(0, 0)
  }
  return [page, go, navigation] as const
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
  const language = useSyncExternalStore(subscribe, getLanguage)
  useEffect(() => {
    document.documentElement.lang = locales[language]
    document.title = t('DataRelay — Web data, delivered')
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        'content',
        t(
          'DataRelay lets teams building on Stellar turn any number published on a web page into an oracle their smart contract can read, without writing code.',
        ),
      )
  }, [language])
  const workspace = useWorkspace()
  const wallet = useWallet()
  // A server with a key pays the fees of passkey wallets, so people can sign in.
  const [canSignIn, setCanSignIn] = useState(false)
  useEffect(() => {
    if (!offline) void serviceInfo().then((info) => setCanSignIn(Boolean(info.wallets)))
  }, [])
  const { data, busy, temporary } = workspace
  const [modal, show] = useState<Modal>(null)
  const [page, go, navigation] = usePage(() => show(null))
  const now = useNow(page === 'Oracle Studio' ? 1000 : 10000)
  const [id, select] = useState('')
  const [url, setUrl] = useState('')
  const [created, setCreated] = useState<string[]>([])
  const [toast, message] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => message(''), 3000)
    return () => clearTimeout(timer)
  }, [toast])

  const current = data.feeds.find((f) => f.id === id)
  const close = () => show(null)
  const studio = (feedId: string) => {
    close()
    go('Oracle Studio')
    history.replaceState(null, '', studioHash(feedId))
  }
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
    setCreated(feeds.map((f) => f.id))
    setUrl('')
    go('Oracles')
    if (!offline) return show('publication')
    if (feeds.length === 1) return details(feeds[0])
    close()
    message(t('{n} oracles created', { n: feeds.length }))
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
              <button
                className="logo"
                aria-label={t('DataRelay home')}
                onClick={() => go('Overview')}
              >
                <Brand size={34} />
                DataRelay
              </button>
              <nav>
                {links
                  .filter(
                    ([label]) => !offline || (label !== 'Explore' && label !== 'Oracle Studio'),
                  )
                  .map(([label, Icon]) => (
                    <button
                      key={label}
                      aria-current={page === label ? 'page' : undefined}
                      onClick={() => go(label)}
                    >
                      <Icon />
                      {label === 'Playground' && !offline ? t('Payments') : t(label)}
                    </button>
                  ))}
              </nav>
              <div className="right">
                <LanguagePicker />
                {canSignIn && (
                  <button className="flat" onClick={() => show('account')}>
                    <KeyRound />
                    {wallet.who
                      ? wallet.who.name || wallet.who.wallet.slice(0, 6) + '…'
                      : t('Sign in')}
                  </button>
                )}
                <button className="flat" onClick={() => show('docs')}>
                  <BookOpen />
                  {t('Docs')}
                </button>
                <span className="environment">
                  <i />
                  {offline ? t('Offline') : 'Stellar Testnet'}
                </span>
              </div>
            </div>
          </header>
          <main className="wrap">
            {temporary && (
              <div className="notice error">
                {t('Browser storage is unavailable. Changes may be lost on reload.')}
              </div>
            )}
            {page === 'Oracles' ? (
              <>
                <section className="hero">
                  <img className="relay-art" alt="" src={courier} />
                  <div className="hero-text">
                    <h1>
                      {t('Your oracle desk')}
                      <span>.</span>
                    </h1>
                    <p>{t('Choose a website or API to send a reading to Stellar.')}</p>
                    <form
                      className="url"
                      onSubmit={(e) => {
                        e.preventDefault()
                        start(url)
                      }}
                    >
                      <Link2 size={21} />
                      <input
                        aria-label={t('Source URL')}
                        placeholder={t('Paste a URL...')}
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                      />
                      <button className="primary">
                        <Plus size={18} />
                        {url.trim() ? t('Suggest data') : t('Create oracle')}
                      </button>
                    </form>
                    <div className="examples">
                      <span>{t('Try an example')}</span>
                      <button onClick={() => start(examplePages.rates)}>
                        {t('Exchange rates')}
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(examplePages.store)}>
                        {t('Store price')}
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(examplePages.assets)}>
                        {t('Stellar assets')}
                        <ArrowUpRight />
                      </button>
                      <button onClick={() => start(ODFL)}>
                        {t('Freight rates')}
                        <ArrowUpRight />
                      </button>
                    </div>
                  </div>
                </section>
                {/* Reset search and status only after a successful creation. */}
                <OracleTable
                  key={created[0]}
                  feeds={data.feeds}
                  busy={busy}
                  now={now}
                  open={details}
                />
                <footer>
                  <Info />
                  {offline && t('Initial values and trends are examples.')}{' '}
                  <button className="flat" onClick={() => show('docs')}>
                    {t('How it works')} <ArrowUpRight />
                  </button>
                  <button className="flat proof-btn" onClick={() => show('proof')}>
                    <ShieldCheck />
                    {t('Testnet proof')}
                  </button>
                </footer>
              </>
            ) : page === 'Explore' ? (
              <>
                <h1>{t('Explore')}</h1>
                <p>
                  {t(
                    'Every oracle in the registry on Stellar Testnet. Any contract can read them, and nobody has to sign in.',
                  )}
                </p>
                <Directory now={now} wallet={wallet.who?.wallet} studio={studio} />
              </>
            ) : page === 'Oracle Studio' ? (
              <Studio key={navigation} feeds={data.feeds} now={now} create={() => start('')} />
            ) : page === 'Activity' ? (
              <>
                <h1>{t('Activity')}</h1>
                <p>{t('Recent checks, publications and payments from this browser.')}</p>
                <ActivityLog logs={data.logs} />
              </>
            ) : (
              <>
                <h1>{offline ? t('Playground') : t('Payments')}</h1>
                <p>
                  {offline
                    ? t('Test how a freight payment responds to a published fuel surcharge.')
                    : t(
                        'An example of a contract that uses an oracle: it pays a freight surcharge in test XLM from a published rate.',
                      )}
                </p>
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
        <ModalBox title={t('Create oracle')} close={close}>
          <Builder initial={url} add={add} wallet={wallet} />
        </ModalBox>
      )}
      {modal === 'publication' && (
        <Publication
          stages={workspace.stages}
          feeds={data.feeds.filter((f) => created.includes(f.id))}
          busy={busy}
          retry={workspace.publish}
          pay={(feed) => {
            if (feed) select(feed.id)
            close()
            go('Playground')
          }}
          close={close}
          open={details}
        />
      )}
      {modal === 'account' && <Account wallet={wallet} close={close} />}
      {modal === 'proof' && (
        <ModalBox title={t('Testnet proof')} close={close}>
          <Proof />
        </ModalBox>
      )}
      {modal === 'docs' && (
        <ModalBox title={t('About DataRelay')} close={close}>
          <Docs />
          {offline && (
            <button className="wide" onClick={() => show('reset')}>
              <RotateCcw />
              {t('Reset sandbox')}
            </button>
          )}
        </ModalBox>
      )}
      {modal === 'reset' && (
        <Confirm
          title={t('Reset sandbox?')}
          text={t(
            'Replace your local oracles, history and payment records with the five examples? Anything already published stays on Testnet.',
          )}
          action={t('Reset sandbox')}
          cancel={close}
          confirm={() => {
            workspace.reset()
            select('')
            go('Oracles')
            setUrl('')
            close()
            message(t('Samples restored'))
          }}
        />
      )}
      {modal === 'delete' && current && (
        <Confirm
          title={t('Delete oracle?')}
          text={t(
            'Remove {name} and its readings from this browser? Activity, payment records and published readings will remain.',
            { name: displayName(current) },
          )}
          action={t('Delete oracle')}
          cancel={() => show('detail')}
          confirm={() => {
            workspace.remove(current)
            close()
            message(t('Oracle deleted'))
          }}
        />
      )}
      {modal === 'detail' && current && (
        <OracleDetail
          feed={current}
          studio={studio}
          busy={busy.includes(id)}
          close={close}
          remove={() => show('delete')}
          togglePause={() => workspace.togglePause(current)}
          refresh={() => workspace.refresh(current, !offline)}
          publish={() => workspace.publish(current)}
          repair={() => start(current.web?.url ?? '')}
          test={() => {
            go('Playground')
            close()
          }}
        />
      )}
    </>
  )
}
/**
 * A page translator, or an extension, replaces text with elements of its own. React then
 * removes or inserts next to a node that is no longer where it left it, the browser refuses
 * and the whole page goes blank. Leave such a removal undone and put such an insertion last.
 */
function tolerateForeignEdits() {
  const { removeChild, insertBefore } = Node.prototype
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T) {
    return child.parentNode === this ? (removeChild.call(this, child) as T) : child
  }
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    node: T,
    before: Node | null,
  ) {
    return insertBefore.call(this, node, before?.parentNode === this ? before : null) as T
  }
}
tolerateForeignEdits()
createRoot(document.getElementById('root')!).render(<App />)
