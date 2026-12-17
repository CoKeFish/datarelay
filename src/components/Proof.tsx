import { useState } from 'react'
import { ArrowUpRight, Download } from 'lucide-react'
import bridge from '../../contracts/deployments/bridge.json'
import proof from '../../contracts/deployments/settlement.json'
import weather from '../../contracts/deployments/weather.json'
import bridgeTemplate from '../../contracts/templates/bridge.json'
import weatherTemplate from '../../contracts/templates/weather.json'
import { contractUrl, txUrl } from '../format'
import { sources } from '../sources'
import { parseTemplate, type Template } from '../template'
import { Val } from './ui'

export function DownloadTemplate({ template }: { template: Template }) {
  return (
    <a
      className="source-link template-file"
      download={template.project + '.json'}
      href={
        'data:application/json;charset=utf-8,' +
        encodeURIComponent(JSON.stringify(template, null, 2) + '\n')
      }
    >
      <Download />
      Download Testnet template
    </a>
  )
}
function TemplateProof() {
  const [project, choose] = useState('bridge')
  const deployment = project === 'bridge' ? bridge : weather
  const template = parseTemplate(project === 'bridge' ? bridgeTemplate : weatherTemplate)
  const tx = deployment.transactions.at(-1)!
  return (
    <div className="proof">
      <label>
        Deployed template
        <select value={project} onChange={(e) => choose(e.target.value)}>
          <option value="bridge">Freight · Registry and consumer</option>
          <option value="weather">Weather · Registry only</option>
        </select>
      </label>
      <div className="metric">
        <div className="small-title">Published readings · Ledger {tx.ledger}</div>
        {template.feeds.map((f) => {
          const r = Object.values(deployment.fields).find((row) => row.source === f.source)!
          return (
            <div className="between template-field" key={f.name}>
              <span>
                {sources[f.source].name}
                <small>
                  Feed #{r.id} · Sequence {r.seq}
                </small>
              </span>
              <Val k={f.source} n={Number(r.value) / 10 ** r.decimals} />
            </div>
          )
        })}
      </div>
      <div className="chain-links">
        {Object.entries(deployment.contracts).map(([key, c]) => (
          <a key={key} target="_blank" rel="noreferrer" href={contractUrl(c.id)}>
            <strong>{key === 'registry' ? 'Oracle Registry' : 'Freight Consumer'}</strong>
            <small>
              {c.id.slice(0, 6)}…{c.id.slice(-5)}
            </small>
            <ArrowUpRight />
          </a>
        ))}
        <a target="_blank" rel="noreferrer" href={txUrl(tx.hash)}>
          <strong>Publication</strong>
          <small>View transaction</small>
          <ArrowUpRight />
        </a>
      </div>
      <DownloadTemplate template={template} />
      <p className="hint">
        Recorded Testnet snapshot. Deploy the template with the local CLI. Signing keys stay outside
        this browser.
      </p>
      <code className="deploy-command">
        npm run oracle:deploy -- contracts/templates/{project}.json
      </code>
    </div>
  )
}
export function Proof() {
  const [templates, setTemplates] = useState(false)
  return (
    <>
      <div className="source-mode proof-switch">
        <button aria-pressed={!templates} onClick={() => setTemplates(false)}>
          Payment receipt
        </button>
        <button aria-pressed={templates} onClick={() => setTemplates(true)}>
          Templates
        </button>
      </div>
      {templates ? <TemplateProof /> : <PaymentProof />}
    </>
  )
}
function PaymentProof() {
  const { contracts, transactions: tx, payment, fields } = proof
  const xlm = (amount: string) =>
    (Number(amount) / 1e7).toLocaleString('en-US', { maximumFractionDigits: 7 })
  const rows = [
    ['Oracle Registry', contracts.registry.id, 'Contract'],
    ['Freight Consumer', contracts.freight.id, 'Contract'],
    ['Three readings published', tx.publish.hash, 'Ledger ' + tx.publish.ledger],
    ['Surcharge transferred', tx.settle.hash, '+' + xlm(payment.amount) + ' XLM'],
    ['Duplicate rejected', tx.duplicate.hash, 'Error ' + tx.duplicate.contractError],
  ]
  return (
    <div className="proof">
      <p>
        Recorded on {new Date(Number(payment.settledAt) * 1000).toISOString().slice(0, 10)} ·
        Stellar Testnet
      </p>
      <div className="metric">
        <div className="small-title">Order #{payment.orderId} · Container freight</div>
        <div className="large">{xlm(payment.amount)} XLM</div>
        <p>
          {xlm(payment.base)} XLM × {fields.container.value.toFixed(2)}% · Test funds
        </p>
      </div>
      <div className="chain-links">
        {rows.map(([name, id, detail]) => (
          <a
            key={name}
            href={id.length === 56 ? contractUrl(id) : txUrl(id)}
            target="_blank"
            rel="noreferrer"
          >
            <strong>{name}</strong>
            <small>{detail}</small>
            <ArrowUpRight />
          </a>
        ))}
      </div>
      <div className="notice">
        The recipient balance stayed at {xlm(payment.afterDuplicate)} XLM after the second attempt.
      </div>
      <p className="hint">
        This receipt comes from a separate Testnet run. Playground simulations and new dashboard
        oracles stay local.
      </p>
    </div>
  )
}
