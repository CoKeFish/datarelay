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
          'Paste a public page or API URL. Choose the values you need. You can group several under one ID.',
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
          'Publish a freight rate and open Payments. The contract checks the category, service date and order ID before paying in test XLM.',
        ],
        [
          Database,
          'What is local',
          'The account key and history stay in this browser. Published data is public on Stellar Testnet. Never send real funds to this account.',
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
