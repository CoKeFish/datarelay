import { t, label } from '../i18n'
import { ArrowUpRight, Database, FlaskConical, Globe2, RefreshCw, ShieldCheck } from 'lucide-react'

export function Docs() {
  return (
    <div className="docs">
      <p>
        {t(
          'DataRelay turns public web data into readings for Stellar applications. Create an oracle here, then publish it to the shared registry on Testnet.',
        )}
      </p>
      {[
        [
          Globe2,
          'Choose a source',
          'Paste any public HTTPS page or JSON address, or choose a preset. DataRelay lists the numbers it finds in tables, text and JSON. Each one you select becomes an oracle. Units are labels you supply.',
        ],
        [
          ShieldCheck,
          'Check the evidence',
          'Review the extracted number, unit and source excerpt. Rust checks the range and pauses large changes. Evidence hashes identify the stored text, not the publisher.',
        ],
        [
          RefreshCw,
          'Keep it current',
          'Local checks run while the page is open. The publishing service continues to update managed oracles after you close it. Samples keep a fixed value.',
        ],
        [
          FlaskConical,
          'Try a payment',
          'In Playground, test a freight order with the wrong category, an expired rate or a repeated order ID. If its oracle is published, the same order can be settled by the contract with test XLM.',
        ],
        [
          Database,
          'What is local',
          'Feeds, history and simulated payments stay in this browser until you publish. Publishing uses a disposable Testnet account whose key is stored here. Never send it real funds. Initial trends are illustrative.',
        ],
      ].map(([Icon, title, copy]) => {
        const Symbol = Icon as typeof Globe2
        return (
          <div key={String(title)}>
            <Symbol />
            <section>
              <strong>{label(String(title))}</strong>
              <p>{label(String(copy))}</p>
            </section>
          </div>
        )
      })}
      <a
        className="source-link"
        href="https://github.com/CoKeFish/datarelay"
        target="_blank"
        rel="noreferrer"
      >
        {t('GitHub repository')} <ArrowUpRight />
      </a>
    </div>
  )
}
