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
import courier from './courier.png'
import { Brand } from './Relay'
import receipt from '../contracts/deployments/settlement.json'
import { sources, valueText, ODFL } from './sources'

function Postmark({ open }: { open: () => void }) {
  return (
    <button className="postmark" onClick={open} aria-label="View Stellar Testnet proof">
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
const testAmount = (amount: string) => (Number(amount) / 1e7).toLocaleString('en-US') + ' XLM'
const rate = valueText('container', fields.container.value) + '%'
const metrics = [
  ['xlm', 'XLM / USD', Stellar],
  ['container', 'Freight', Truck],
  ['temp', 'NYC weather', CloudSun],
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
        <main onClick={() => setMenu(false)}>
          <section className="intro frame">
            <div className="pitch">
              <h1>
                Web data,
                <br />
                <em>delivered.</em>
              </h1>
              <p>
                Turn websites and APIs into oracles for Stellar smart contracts. No code required.
              </p>
              <div className="hero-actions">
                <button className="create" onClick={() => create('')}>
                  Create oracle <ArrowRight />
                </button>
                <button className="try" onClick={demo}>
                  <span>
                    <Play />
                  </span>
                  Try demo
                </button>
              </div>
            </div>
            <div className="dispatch">
              <img src={courier} alt="" fetchPriority="high" width="1254" height="1254" />
              <Postmark open={proof} />
            </div>
          </section>
          <section className="strip" aria-label="Example feeds">
            <div className="market frame">
              <h2>Sample feeds</h2>
              {metrics.map(([key, title, Icon]) => {
                const src = sources[key]
                return (
                  <button key={key} onClick={() => create(src.url)} title={'Build from ' + src.org}>
                    <Icon />
                    {title}
                    <strong>
                      {valueText(key, src.value)}
                      {key === 'temp' || key === 'container' ? src.unit : ''}
                    </strong>
                  </button>
                )
              })}
            </div>
          </section>
          <section id="process">
            <div className="route frame">
              <div>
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
              <div className="universe">
                <Globe />
                <div className="case">
                  <div className="case-heading">
                    <Truck /> Freight oracle <span>0{step + 1} / 04</span>
                  </div>
                  <div className="readout" aria-live="polite" aria-atomic="true">
                    <Symbol />
                    {label}
                    <strong>{value}</strong>
                    {note}
                  </div>
                  <button
                    className="create"
                    onClick={() => (step === 3 ? proof() : setStep(step + 1))}
                  >
                    {step === 3 ? 'View Testnet proof' : 'Next step'} <ArrowRight />
                  </button>
                </div>
              </div>
            </div>
          </section>
          <footer className="endcap frame">
            <div className="wordmark">
              <Brand size={28} />
              DataRelay
            </div>
            <button onClick={launch}>
              View workspace <ArrowUpRight />
            </button>
            <button onClick={() => create(ODFL)}>
              Build a freight oracle <ArrowUpRight />
            </button>
          </footer>
        </main>
      </div>
    </div>
  )
}
