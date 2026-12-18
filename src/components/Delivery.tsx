import { useId } from 'react'
import letter from '../brand.svg'
import { Check, AlertCircle } from 'lucide-react'
import { t } from '../i18n'
import type { PublicationStages } from '../useWorkspace'
import './delivery.css'

type Phase = PublicationStages[string] | 'complete'

function Layer({ y, top, shading }: { y: number; top?: boolean; shading: string }) {
  return (
    <g transform={`translate(240 ${y})`}>
      <g className="layer">
        <path fill="#5432db" d="M-47 0v12q0 4 6 7L-5 35q5 2 10 0l36-16q6-3 6-7V0Z" />
        <path fill={shading} d="M0 21v15l41-17q6-3 6-7V0Z" />
        <path
          fill={top ? '#ffca36' : '#fff1d8'}
          d="M-43-4l37-17q6-3 12 0L43-4q8 4 0 8L6 21q-6 3-12 0L-43 4q-8-4 0-8Z"
        />
        <path d="M-36 14l14 6" />
        <circle cx="-12" cy="24" r="2.6" stroke="none" fill="#ffcb45" />
        {top && (
          <path fill="currentColor" stroke="none" d="M0-15Q4-2 30 0Q4 3 0 16Q-4 3-30 0Q-4-2 0-15" />
        )}
      </g>
    </g>
  )
}

function Route({ delivered, receipt }: { delivered: boolean; receipt: string }) {
  const dots = useId()
  const shading = `url(#${dots})`
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 480 148"
      fill="none"
      color="#161326"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="delivery-art"
    >
      <defs>
        <pattern
          id={dots}
          patternUnits="userSpaceOnUse"
          width="4"
          height="4"
          patternTransform="rotate(32)"
        >
          <circle cx="2" cy="2" r="1.05" fill="currentColor" stroke="none" />
        </pattern>
      </defs>
      <g strokeWidth="2.3" strokeDasharray="3 7">
        <path className="to-oracle" d="M130 67Q163 47 201 72" />
        <path className="to-stellar" d="M280 76Q319 108 364 74" />
      </g>
      <g className="oracle">
        <ellipse cx="240" cy="122" rx="47" ry="4" fill="currentColor" stroke="none" />
        <g className="oracle-stack">
          <Layer y={84} shading={shading} />
          <Layer y={65} shading={shading} />
          <Layer y={46} shading={shading} top />
        </g>
      </g>
      <g className="registry">
        <ellipse cx="400" cy="122" rx="43" ry="4" fill="currentColor" stroke="none" />
        <g className="contract">
          <g transform="rotate(8 400 72)">
            <path d="M366 40q0-6 6-6h43l20 19v56q0 6-6 6h-57q-6 0-6-6Z" fill="#5432db" />
            <path
              d="M366 40q0-6 6-6h43l20 19v56q0 6-6 6h-57q-6 0-6-6Z"
              fill={shading}
              stroke="none"
            />
            <path d="M360 33q0-6 6-6h43l20 19v56q0 6-6 6h-57q-6 0-6-6Z" fill="#fff1d8" />
            <path d="M409 27v14q0 5 5 5h15Z" fill="#ffca36" />
            <g transform="translate(394 63) rotate(-8)">
              <circle r="14" fill="#ffca36" />
              <path d="M-20 7 20-12M-20 13 20-6" stroke="#fff1d8" strokeWidth="6" />
              <path d="M-20 7 20-12M-20 13 20-6" />
            </g>
            <path d="M374 89h40m-40 9h26" />
          </g>
        </g>
      </g>
      <g className="data-letter">
        <image href={letter} width="52" height="37" x="-29" y="-18" />
      </g>
      {delivered && (
        <g key={receipt} className="confirmation-mark">
          <circle cx="426" cy="98" r="21" fill="#075e40" stroke="#fff9ea" strokeWidth="4" />
          <circle cx="426" cy="98" r="21" stroke="#075e40" strokeWidth="1.6" />
          <path d="m417 98 6 6 12-13" stroke="#fff9ea" strokeWidth="4" />
          <path d="m439 72 5-10m3 17 12-6m-9 15 11-1" stroke="#075e40" strokeWidth="3" />
        </g>
      )}
    </svg>
  )
}

export function Delivery({
  phase,
  failed,
  receipt,
}: {
  phase: Phase
  failed: boolean
  receipt: string
}) {
  const steps = [
    ['prepare', t('Prepare')],
    ['register', t('Register')],
    ['publish', t('First reading')],
  ] as const
  const current = phase === 'complete' ? steps.length : steps.findIndex(([key]) => key === phase)
  return (
    <div className="delivery" data-phase={phase} data-failed={failed}>
      <div className="delivery-route" aria-hidden="true">
        <div className="print" />
        <Route delivered={phase === 'complete'} receipt={receipt} />
      </div>
      <ol aria-label={t('Publication')}>
        {steps.map(([key, name], i) => (
          <li
            key={key}
            aria-current={i === current ? 'step' : undefined}
            className={i < current ? 'passed-step' : i === current ? 'active-step' : ''}
          >
            <span aria-hidden="true">
              {i < current ? <Check /> : i === current && failed ? <AlertCircle /> : i + 1}
            </span>
            {name}
          </li>
        ))}
      </ol>
    </div>
  )
}
