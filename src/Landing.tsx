import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CloudSun,
  Euro,
  Menu,
  Play,
  Truck,
  X,
  Globe2,
  ScanLine,
  ShieldCheck,
  Blocks,
} from 'lucide-react'
import { Globe } from './Globe'
import { Brand, Chart } from './Relay'
import receipt from '../contracts/deployments/settlement.json'
import { seed } from './engine'
import { sources, valueText, ODFL } from './sources'

function Stellar() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.45"
      aria-hidden="true"
    >
      <path d="M5.4 19.3A11.1 11.1 0 0 1 22.8 7.2M26.6 12.7A11.1 11.1 0 0 1 9.2 24.8M1 21.7 31 6.4M1 26 31 10.7" />
    </svg>
  )
}

const samples = seed().feeds
const { payment, fields } = receipt
const testAmount = (amount: string) => (Number(amount) / 1e7).toLocaleString('en-US') + ' XLM'
const rate = valueText('container', fields.container.value) + '%'
const example = (key: keyof typeof sources) => valueText(key, sources[key].value)
const metrics = [
  ['xlm', 'XLM / USD', Stellar],
  ['container', 'Freight surcharge', Truck],
  ['temp', 'New York weather', CloudSun],
  ['eur', 'EUR / USD', Euro],
] as const
const stages = [
  [
    Globe2,
    'Pick a source',
    'Start with a supported website or paste a public JSON API link.',
    'Source',
    'odfl.com',
    'Fuel surcharge table',
  ],
  [
    ScanLine,
    'Choose the fields',
    'Select the container rate from the table. You can track several fields from one source.',
    'Container · ODFL 705',
    rate,
    'LTL rate excluded',
  ],
  [
    ShieldCheck,
    'Check the reading',
    'Verify the rate, shipment type and service date before the contract uses the value.',
    'Validation',
    'Passed',
    'Container rate within bounds',
  ],
  [
    Blocks,
    'Use it on Stellar',
    'Inspect a recorded Testnet transaction where a contract used the rate to pay a surcharge.',
    'Testnet payment',
    testAmount(payment.amount),
    testAmount(payment.base) + ' × ' + rate,
  ],
] as const

type Props = {
  launch: () => void
  demo: () => void
  docs: () => void
  proof: () => void
  create: (url: string) => void
}

export function Landing({ launch, demo, docs, proof, create }: Props) {
  const [menu, setMenu] = useState(false)
  const [step, setStep] = useState(0)
  const [Symbol, , , label, value, note] = stages[step]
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
        <div className="sky" aria-hidden="true" />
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
            aria-label="Toggle menu"
            aria-expanded={menu}
            aria-controls="site-nav"
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
          <nav
            aria-label="Main"
            className={menu ? 'expanded' : ''}
            id="site-nav"
            onClick={() => setMenu(false)}
          >
            <button onClick={explain}>How it works</button>
            <button onClick={demo}>Playground</button>
            <button onClick={proof}>Testnet proof</button>
            <button onClick={docs}>
              Docs <ArrowUpRight />
            </button>
          </nav>
          <button className="portal" onClick={launch}>
            Launch app <ArrowUpRight />
          </button>
        </header>
        <main className="frame" onClick={() => setMenu(false)}>
          <section className="intro">
            <div className="universe" role="group" aria-label="Example data routes">
              <Globe />
              <div aria-hidden="true" className="beacon north">
                <CloudSun />
                NYC <b>{example('temp')}°C</b>
              </div>
              <div aria-hidden="true" className="beacon east">
                <Euro />
                EUR / USD <b>{example('eur')}</b>
              </div>
              <div aria-hidden="true" className="beacon west">
                <Truck />
                Freight <b>{example('container')}%</b>
              </div>
            </div>
            <div className="pitch">
              <button className="built" onClick={proof}>
                <Stellar />
                Built on Stellar <ChevronRight />
              </button>
              <h1>
                Web data,
                <br />
                <span>onchain.</span>
              </h1>
              <p>
                Turn websites and APIs into oracles for Stellar smart contracts. No code required.
              </p>
              <div className="hero-actions">
                <button className="create" onClick={() => create('')}>
                  Create oracle <ArrowRight />
                </button>
                <button className="try" onClick={demo}>
                  <Play />
                  Try demo
                </button>
              </div>
            </div>
          </section>
          <section className="examples-strip" aria-label="Example feeds">
            <div className="strip-title">
              <h2>Example feeds</h2>
              <button onClick={launch}>
                View workspace <ArrowUpRight />
              </button>
            </div>
            <div className="market">
              {metrics.map(([key, title, Icon]) => {
                const src = sources[key]
                const sample = samples.find((s) => s.key === key)!
                return (
                  <button key={key} onClick={() => create(src.url)} title={'Build from ' + src.org}>
                    <span className={'currency ' + key}>
                      <Icon />
                    </span>
                    <span className="feed-sample">
                      {title}
                      <strong>
                        {valueText(key, src.value)}
                        {key === 'temp' || key === 'container' ? src.unit : ''}
                      </strong>
                    </span>
                    <Chart color={src.color} points={sample.points} />
                  </button>
                )
              })}
            </div>
          </section>
          <section id="process">
            <div>
              <div className="overline">How it works</div>
              <h2>From source to Stellar.</h2>
              {stages.map(([Icon, title, description], i) => (
                <div className="stage" key={title}>
                  <button
                    aria-expanded={step === i}
                    aria-disabled={step === i}
                    onClick={() => setStep(i)}
                  >
                    <Icon />
                    {title}
                    <ChevronRight />
                  </button>
                  {step === i && <p>{description}</p>}
                </div>
              ))}
            </div>
            <div className="case">
              <div className="case-heading">
                <Truck /> Freight oracle <span>0{step + 1} / 04</span>
              </div>
              <div className="readout" key={step} aria-live="polite">
                <Symbol />
                {label}
                <strong>{value}</strong>
                {note}
              </div>
              <button className="create" onClick={() => (step === 3 ? proof() : setStep(step + 1))}>
                {step === 3 ? 'View Testnet proof' : 'Next step'} <ArrowRight />
              </button>
            </div>
          </section>
          <footer className="endcap">
            <div className="wordmark">
              <Brand size={28} />
              DataRelay
            </div>
            <button onClick={() => create(ODFL)}>
              Build a freight oracle <ArrowUpRight />
            </button>
          </footer>
        </main>
      </div>
    </div>
  )
}
