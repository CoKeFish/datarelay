import { offline } from './engine'
import { LanguagePicker } from './components/LanguagePicker'
import { localizedValue as valueText, txUrl } from './format'
import { t, label, locale } from './i18n'
import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  CloudSun,
  Euro,
  Menu,
  Play,
  Truck,
  X,
} from 'lucide-react'
import { Globe } from './Globe'
import courier from './courier.png'
import { Brand } from './Relay'
import { reading } from '../contracts/deployments/reader.json'
import receipt from '../contracts/deployments/settlement.json'
import { examplePages, sources } from './sources'

function Postmark({ open }: { open: () => void }) {
  return (
    <button className="postmark" onClick={open} aria-label={t('View Stellar Testnet proof')}>
      <svg viewBox="0 0 180 112" fill="none" aria-hidden="true">
        <circle cx="55" cy="56" r="52" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="55" cy="56" r="33" stroke="currentColor" strokeWidth="1.5" />
        <path id="post-top" d="M17 56a38 38 0 0 1 76 0" />
        <path id="post-bottom" d="M8 56a47 47 0 0 0 94 0" />
        <g fill="currentColor" textAnchor="middle">
          <text>
            <textPath href="#post-top" startOffset="50%">
              STELLAR
            </textPath>
          </text>
          <text>
            <textPath href="#post-bottom" startOffset="50%">
              TESTNET
            </textPath>
          </text>
          <circle cx="13" cy="56" r="2.5" />
          <circle cx="97" cy="56" r="2.5" />
        </g>
        <g transform="translate(32,33) scale(1.44)">
          <Stellar />
        </g>
        {[33, 44, 55, 66, 77].map((y) => (
          <path
            key={y}
            d={'M106 ' + y + ' q14 -8 34 0 t35 0'}
            stroke="currentColor"
            strokeWidth="2.5"
          />
        ))}
      </svg>
    </button>
  )
}
function Stellar() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="32"
      height="32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.45"
      aria-hidden="true"
    >
      <path d="M5.4 19.3A11.1 11.1 0 0 1 22.8 7.2M26.6 12.7A11.1 11.1 0 0 1 9.2 24.8M1 21.7 31 6.4M1 26 31 10.7" />
    </svg>
  )
}

const { payment, fields } = receipt
const testAmount = (amount: string) => (Number(amount) / 1e7).toLocaleString(locale()) + ' XLM'
const metrics = [
  ['xlm', 'XLM / USD', Stellar],
  ['container', 'Freight', Truck],
  ['temp', 'NYC weather', CloudSun],
  ['eur', 'EUR / USD', Euro],
] as const
function Trail({ loop }: { loop?: boolean }) {
  return (
    <svg
      className="trail"
      viewBox="0 0 220 80"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        strokeDasharray="5 7"
        d={loop ? 'M6 51C89 99 159 4 100 14C53 23 132 103 211 30' : 'M6 30Q105 105 212 25'}
      />
      <path d={loop ? 'M194 30L213 28L210 46' : 'M194 25L214 24L209 44'} />
    </svg>
  )
}

function Delivery({ create, proof }: Pick<Props, 'create' | 'proof'>) {
  const rate = valueText('container', fields.container.value) + '%'
  const [detail, setDetail] = useState(false)
  return (
    <section id="process" aria-labelledby="process-title" className="frame">
      <h2 id="process-title">
        {t('From source to')} <em>Stellar.</em>
      </h2>
      <ol className="journey">
        <li>
          <div className="print" aria-hidden="true" />
          <Trail loop />
          <div>
            <h3>{t('Pick a source')}</h3>
            <p>
              {t(
                'Paste any public page or API address. AI finds the numbers that matter, and you choose the ones your contract needs.',
              )}
            </p>
          </div>
        </li>
        <li>
          <div className="print" aria-hidden="true" />
          <Trail />
          <div>
            <h3>{t('Check the reading')}</h3>
            <p>
              {t('Review the value, unit and source evidence. Set how often to check for changes.')}
            </p>
          </div>
        </li>
        <li>
          <div className="print" aria-hidden="true" />
          <div>
            <h3>{t('Publish on Stellar')}</h3>
            <p>
              {t(
                'Publish your oracle to Testnet so a smart contract can read it and act on the result.',
              )}
            </p>
          </div>
        </li>
      </ol>
      <div className="waybill">
        <div className="postage">
          <Globe />
        </div>
        <div className="order">
          <p className="small-title">{t('One example of a contract that uses an oracle')}</p>
          <h3>{t('Euro to yen · oracle #{id}', { id: reading.feed })}</h3>
          <p>
            {t('A contract on Stellar Testnet read')}{' '}
            <strong>
              {reading.value.toLocaleString(locale())} {reading.unit}
            </strong>{' '}
            {t('per euro, a rate that the European Central Bank publishes on its website.')}
          </p>
          <button
            className="trace"
            aria-expanded={detail}
            aria-controls="receipt-detail"
            onClick={() => setDetail(!detail)}
          >
            {t(detail ? 'Hide details' : 'What else can a contract do?')} <ChevronDown />
          </button>
        </div>
        <div className="stub">
          <a className="portal" href={txUrl(reading.transaction)} target="_blank" rel="noreferrer">
            {t('View transaction')} <ArrowUpRight />
          </a>
          <button className="trace" onClick={() => create(examplePages.rates)}>
            {t('Build this oracle')} <ArrowRight />
          </button>
        </div>
        <div hidden={!detail} id="receipt-detail">
          <p>
            {t(
              'It can refuse a reading. This one gets nothing when the reading is too old, and does not accept an oracle that follows another rule.',
            )}
          </p>
          <p>{t('It can also pay.')}</p>
          <p>
            {t(
              "A second contract paid a surcharge of {amount} on a freight order of {base}, using the {rate} that an oracle read on a carrier's page. It checked the service date and rejected a second payment.",
              { amount: testAmount(payment.amount), base: testAmount(payment.base), rate },
            )}
          </p>
          <button className="trace" onClick={proof}>
            {t('View Testnet proof')} <ArrowUpRight />
          </button>
        </div>
      </div>
    </section>
  )
}

type Props = {
  launch: () => void
  demo: () => void
  docs: () => void
  proof: () => void
  create: (url: string) => void
}

export function Landing({ launch, demo, docs, proof, create }: Props) {
  const [menu, setMenu] = useState(false)
  function explain() {
    document.getElementById('process')?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  return (
    <div
      className="landing"
      onKeyDown={(e) => {
        if (menu && e.key === 'Escape') {
          setMenu(false)
          e.currentTarget.querySelector<HTMLButtonElement>('.menu-toggle')?.focus()
        }
      }}
    >
      <div className="horizon">
        <header
          className="masthead frame"
          onBlur={(e) => {
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenu(false)
          }}
        >
          <div className="wordmark">
            <Brand />
            DataRelay
          </div>
          <button
            className="menu-toggle"
            aria-label={t('Toggle menu')}
            aria-expanded={menu}
            aria-controls="site-nav"
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
          <nav
            aria-label={t('Main')}
            className={menu ? 'expanded' : ''}
            id="site-nav"
            onClick={() => setMenu(false)}
          >
            <button onClick={explain}>{t('How it works')}</button>
            <button onClick={demo}>{offline ? t('Playground') : t('Payments')}</button>
            <button onClick={proof}>{t('Testnet proof')}</button>
            <button onClick={docs}>
              {t('Docs')} <ArrowUpRight />
            </button>
          </nav>
          <LanguagePicker />
          <button className="portal" onClick={launch}>
            {t('Launch app')} <ArrowUpRight />
          </button>
        </header>
        <main onClick={() => setMenu(false)}>
          <section className="intro frame">
            <div className="pitch">
              <h1>
                {t('Web data,')}
                <br />
                <em>{t('delivered.')}</em>
              </h1>
              <p>
                {t(
                  'DataRelay lets teams building on Stellar turn any number published on a web page into an oracle their smart contract can read, without writing code.',
                )}
              </p>
              <p className="who">
                {t(
                  "For example, a central bank's rate table, a store price or a carrier's fuel surcharge. The page must be public and accept automated readers.",
                )}
              </p>
              <div className="hero-actions">
                <button className="create" onClick={() => create('')}>
                  {t('Create oracle')} <ArrowRight />
                </button>
                <button className="try" onClick={offline ? demo : () => create(examplePages.rates)}>
                  <span>
                    <Play />
                  </span>
                  {offline ? t('Try demo') : t('Try an example')}
                </button>
              </div>
            </div>
            <div className="dispatch">
              <img src={courier} alt="" fetchPriority="high" width="1254" height="1254" />
              <Postmark open={proof} />
            </div>
          </section>
          <section className="strip" aria-label={t('Example feeds')}>
            <div className="market frame">
              <h2>{t('Sample feeds')}</h2>
              {metrics.map(([key, title, Icon]) => {
                const src = sources[key]
                return (
                  <button
                    key={key}
                    onClick={() => create(src.url)}
                    title={t('Build from {name}', { name: src.org })}
                  >
                    <Icon />
                    {label(title)}
                    <strong>
                      {valueText(key, src.value)}
                      {key === 'temp' || key === 'container' ? src.unit : ''}
                    </strong>
                  </button>
                )
              })}
            </div>
          </section>
          <Delivery proof={proof} create={create} />
          <footer className="endcap frame">
            <div className="wordmark">
              <Brand size={28} />
              DataRelay
            </div>
            <button onClick={launch}>
              {t('View workspace')} <ArrowUpRight />
            </button>
            <button onClick={docs}>
              {t('Docs')} <ArrowUpRight />
            </button>
          </footer>
        </main>
      </div>
    </div>
  )
}
