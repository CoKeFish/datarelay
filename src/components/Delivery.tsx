import { Check, AlertCircle } from 'lucide-react'
import { t } from '../i18n'
import type { PublicationStages } from '../useWorkspace'
import './delivery.css'

type Phase = PublicationStages[string] | 'complete'

function Layer({ y, top = false }: { y: number; top?: boolean }) {
  return (
    <g transform={'translate(240 ' + y + ')'}>
      <g className="layer">
        <path fill="#372394" d="M-48 0v11q0 3 4 5L-5 34q5 2 10 0l39-18q4-2 4-5V0Z" />
        <path fill="#8367ff" d="M-48 0v11q0 3 4 5L-5 34l5 1V21Z" />
        <path
          fill={top ? '#ffcb45' : '#ad9aff'}
          d="M-45-3l40-18q5-2 10 0l40 18q7 3 0 7L5 23q-5 2-10 0L-45 4q-7-4 0-7Z"
        />
        <path d="M-38 14l4 2m5 2 4 2m5 2 4 2" stroke="#191622" />
        <circle cx="34" cy="14" r="2.6" stroke="none" fill="#ffdc72" />
        {top && (
          <path fill="#191622" stroke="none" d="M0-15Q3-2 29 0Q3 3 0 16Q-3 3-29 0Q-3-2 0-15" />
        )}
      </g>
    </g>
  )
}

function Route({ delivered, receipt }: { delivered: boolean; receipt: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 480 148"
      fill="none"
      stroke="#191622"
      strokeWidth="2.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="delivery-art"
    >
      <g stroke="none" fill="#d6cdf9">
        <ellipse cx="81" cy="118" rx="50" ry="6" />
        <ellipse cx="240" cy="120" rx="55" ry="7" />
        <ellipse cx="399" cy="118" rx="46" ry="6" />
      </g>
      <path
        d="M110 80Q156 36 203 72M276 77Q320 116 372 74"
        stroke="#8a7bb5"
        strokeWidth="2.5"
        strokeDasharray="2 7"
      />
      <path
        className="route-dots"
        d="M110 80Q156 36 203 72M276 77Q320 116 372 74"
        stroke="#5132e8"
        strokeWidth="3"
        strokeDasharray="2 7"
      />
      <g transform="rotate(-7 79 77)">
        <rect x="35" y="41" width="88" height="70" rx="8" fill="#5132e8" />
        <rect x="40" y="36" width="88" height="70" rx="8" fill="#fffdf6" />
        <path d="M40 52h88M49 44h1m6 0h1m6 0h1" />
        <path d="M54 68h18m-18 9h10M54 95h60" strokeWidth="3" />
        <path
          className="web-trace"
          d="M58 89l22-16 12 6 19-17m-9 0h9v9"
          stroke="#5132e8"
          strokeWidth="4"
        />
      </g>
      <g className="oracle-stack">
        <Layer y={84} />
        <Layer y={65} />
        <Layer y={46} top />
      </g>
      <g className="registry">
        <g transform="rotate(8 400 72)">
          <path d="M367 39q0-5 6-5h43l19 19v59q0 5-5 5h-58q-5 0-5-5Z" fill="#5132e8" />
          <path d="M362 34q0-5 6-5h43l19 19v59q0 5-5 5h-58q-5 0-5-5Z" fill="#fffdf6" />
          <path d="M411 29v14q0 5 5 5h14Z" fill="#ffcb45" />
          <g transform="translate(396 64) rotate(-8)">
            <circle r="14" fill="#ffcb45" strokeWidth="3.2" />
            <path d="M-20 7 20-12M-20 13 20-6" stroke="#fffdf6" strokeWidth="6" />
            <path d="M-20 7 20-12M-20 13 20-6" strokeWidth="3.2" />
          </g>
          <path d="M376 91h39m-39 9h26" strokeWidth="3" />
        </g>
      </g>
      <g stroke="none" fill="#5132e8">
        <path d="M147 24q1 11 11 12-10 1-11 12-1-11-11-12 10-1 11-12M325 34q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8M166 92q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
      </g>
      {delivered && (
        <g key={receipt}>
          <g className="data-letter">
            <rect x="-19" y="-13" width="38" height="27" rx="3" stroke="#fffdf6" strokeWidth="7" />
            <path d="M-17-8h-17l6 6h-12l8 7h-5l12 7h12Z" fill="#8066ff" />
            <rect x="-19" y="-13" width="38" height="27" rx="3" fill="#ffcb45" />
            <path d="M-17-11 0 2l17-13" fill="#ffe39b" />
            <path d="M0-5Q1 1 8 2Q1 3 0 10Q-1 3-8 2Q-1 1 0-5" fill="#191622" stroke="none" />
          </g>
          <g className="confirmation-mark">
            <circle cx="426" cy="98" r="21" fill="#096340" stroke="#fffdf6" strokeWidth="4" />
            <circle cx="426" cy="98" r="21" stroke="#096340" strokeWidth="1.6" />
            <path d="m417 98 6 6 12-13" stroke="white" strokeWidth="4" />
            <path d="m439 72 5-10m3 17 12-6m-9 15 11-1" stroke="#096340" strokeWidth="3" />
          </g>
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
      <Route delivered={phase === 'complete'} receipt={receipt} />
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
