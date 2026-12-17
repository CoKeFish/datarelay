import { t, label, locale, numberText } from '../i18n'
import { useState } from 'react'
import { ArrowUpRight, Download } from 'lucide-react'
import bridge from '../../contracts/deployments/bridge.json'
import proof from '../../contracts/deployments/settlement.json'
import weather from '../../contracts/deployments/weather.json'
import bridgeTemplate from '../../contracts/templates/bridge.json'
import weatherTemplate from '../../contracts/templates/weather.json'
import { contractUrl, txUrl, shortDate } from '../format'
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
      {t('Download Testnet template')}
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
        {t('Deployed template')}
        <select value={project} onChange={(e) => choose(e.target.value)}>
          <option value="bridge">{t('Freight · Registry and consumer')}</option>
          <option value="weather">{t('Weather · Registry only')}</option>
        </select>
      </label>
      <div className="metric">
        <div className="small-title">
          {t('Published readings · Ledger')} {tx.ledger}
        </div>
        {template.feeds.map((f) => {
          const r = Object.values(deployment.fields).find((row) => row.source === f.source)!
          return (
            <div className="between template-field" key={f.name}>
              <span>
                {label(sources[f.source].name)}
                <small>{t('Feed #{id} · Sequence {seq}', { id: r.id, seq: r.seq })}</small>
              </span>
              <Val k={f.source} n={Number(r.value) / 10 ** r.decimals} />
            </div>
          )
        })}
      </div>
      <div className="chain-links">
        {Object.entries(deployment.contracts).map(([key, c]) => (
          <a key={key} target="_blank" rel="noreferrer" href={contractUrl(c.id)}>
            <strong>{key === 'registry' ? t('Oracle Registry') : t('Freight Consumer')}</strong>
            <small>
              {c.id.slice(0, 6)}…{c.id.slice(-5)}
            </small>
            <ArrowUpRight />
          </a>
        ))}
        <a target="_blank" rel="noreferrer" href={txUrl(tx.hash)}>
          <strong>{t('Publication')}</strong>
          <small>{t('View transaction')}</small>
          <ArrowUpRight />
        </a>
      </div>
      <DownloadTemplate template={template} />
      <p className="hint">
        {t(
          'Recorded Testnet snapshot. Deploy the template with the local CLI. Signing keys stay outside this browser.',
        )}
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
          {t('Payment receipt')}
        </button>
        <button aria-pressed={templates} onClick={() => setTemplates(true)}>
          {t('Templates')}
        </button>
      </div>
      {templates ? <TemplateProof /> : <PaymentProof />}
    </>
  )
}
function PaymentProof() {
  const { contracts, transactions: tx, payment, fields } = proof
  const xlm = (amount: string) =>
    (Number(amount) / 1e7).toLocaleString(locale(), { maximumFractionDigits: 7 })
  const rows = [
    [t('Oracle Registry'), contracts.registry.id, t('Contract')],
    [t('Freight Consumer'), contracts.freight.id, t('Contract')],
    [t('Three readings published'), tx.publish.hash, 'Ledger ' + tx.publish.ledger],
    [t('Surcharge transferred'), tx.settle.hash, '+' + xlm(payment.amount) + ' XLM'],
    [t('Duplicate rejected'), tx.duplicate.hash, t('Error ') + tx.duplicate.contractError],
  ]
  return (
    <div className="proof">
      <p>
        {t('Recorded on')}{' '}
        {shortDate(new Date(Number(payment.settledAt) * 1000).toISOString().slice(0, 10))} · Stellar
        Testnet
      </p>
      <div className="metric">
        <div className="small-title">
          {t('Order #{id} · Container freight', { id: payment.orderId })}
        </div>
        <div className="large">{xlm(payment.amount)} XLM</div>
        <p>
          {xlm(payment.base)} XLM × {numberText(fields.container.value, 2)}
          {t('% · Test funds')}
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
        {t('The recipient balance stayed at')} {xlm(payment.afterDuplicate)}{' '}
        {t('XLM after the second attempt.')}
      </div>
      <p className="hint">
        {t(
          'This receipt comes from a separate Testnet run. Playground simulations and new dashboard oracles stay local.',
        )}
      </p>
    </div>
  )
}
