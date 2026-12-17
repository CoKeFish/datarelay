import { useId } from 'react'

export function Brand({ size = 32 }: { size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" width={size} height={size} fill="currentColor">
      <path d="M18 1 35 10 18 19 1 10Z" />
      <path d="m1 17.7 4.2-2.2L18 22.2l12.8-6.7 4.2 2.2-17 9z" />
      <path d="m1 25.5 4.2-2.2L18 30l12.8-6.7 4.2 2.2-17 9z" />
    </svg>
  )
}
const routes = [
  'M-20 101H93L165 137H212',
  'M-10 63H81L194 120H218',
  'M-20 146H128L172 168H226',
  'M-12 218H60L123 186H189L243 159',
  'M20 285L149 220H222L266 198',
  'M102 317L222 257H284L325 236',
  'M215 310L270 282H347L430 240H590',
  'M410 168H478L547 203H611',
  'M405 151H486L586 101',
  'M361 134L475 76H569',
  'M365 113L429 81V50L520 4',
  'M319 95L360 74V41L460 -9',
  'M279 86L245 69V38L136 -17',
  'M230 97L174 69V39L80 -8',
  'M149 300L269 240H311L397 197H456L554 246',
  'M-10 267L81 221H134L181 198H205',
  'M410 116H461L537 78H614',
  'M26 9L142 67V78L212 113',
  'M457 296L407 270H376L338 251',
  'M384 175H441L565 237',
  'M44 183H94L133 163H188',
]
const nodes = [
  [93, 101],
  [81, 63],
  [128, 146],
  [123, 186],
  [149, 220],
  [222, 257],
  [430, 240],
  [478, 168],
  [486, 151],
  [475, 76],
  [429, 50],
  [360, 41],
  [245, 38],
  [174, 69],
  [456, 197],
  [81, 221],
  [461, 116],
  [142, 67],
  [407, 270],
  [441, 175],
  [94, 183],
]
export function RelayArt() {
  const id = useId().replace(/:/g, '')
  const key = (s: string) => id + s
  const url = (s: string) => 'url(#' + key(s) + ')'
  return (
    <svg aria-hidden="true" className="relay-art" viewBox="0 0 570 302" fill="none">
      <defs>
        <pattern id={key('mesh')} patternUnits="userSpaceOnUse" width="36" height="18">
          <path stroke="#43dac3" strokeOpacity=".12" strokeWidth=".55" d="M0 0 36 18M36 0 0 18" />
          <circle cx="18" cy="9" r=".85" fill="#7fffe3" fillOpacity=".33" />
        </pattern>
        <radialGradient id={key('aura')}>
          <stop stopColor="#20efc1" stopOpacity=".4" />
          <stop offset=".6" stopColor="#1ceabb" stopOpacity=".09" />
          <stop offset="1" stopColor="#2aded3" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={key('face')} x1="0%" y1="0%" x2="90%" y2="100%">
          <stop stopColor="#126d68" />
          <stop offset=".53" stopColor="#134641" />
          <stop offset="1" stopColor="#117a66" />
        </linearGradient>
        <linearGradient id={key('side')}>
          <stop stopColor="#1bb293" />
          <stop offset=".1" stopColor="#085855" />
          <stop offset=".44" stopColor="#119480" />
          <stop offset=".5" stopColor="#67ffe1" />
          <stop offset=".58" stopColor="#1d8c7b" />
          <stop offset=".91" stopColor="#105c58" />
          <stop offset="1" stopColor="#39edba" />
        </linearGradient>
        <linearGradient id={key('edge')} x1="0%" y1="80%" x2="100%" y2="20%">
          <stop stopColor="#41b699" />
          <stop offset=".4" stopColor="#adffeb" />
          <stop offset="1" stopColor="#33e9be" />
        </linearGradient>
        <filter id={key('glow')} x="-80%" y="-100%" width="260%" height="300%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <path
          id={key('plate')}
          d="M-124 -6L-13 -62Q0 -68 13 -62L124 -6Q137 0 124 7L13 63Q0 69 -13 63L-124 7Q-137 0 -124 -6Z"
        />
      </defs>
      <rect width="570" height="302" fill={url('mesh')} />
      <ellipse cx="312" cy="163" rx="270" ry="177" fill={url('aura')} />
      <g>
        {routes.map((d, i) => (
          <g key={i}>
            <path
              d={d}
              stroke="#52eac6"
              strokeOpacity={i % 3 === 0 ? 0.62 : 0.28}
              strokeWidth={i % 3 === 0 ? 1.2 : 0.9}
            />
            <path
              className="pulse-trace"
              d={d}
              stroke="#8affe0"
              strokeDasharray="12 380"
              strokeDashoffset={-i * 31}
              strokeWidth="1.5"
              style={{ animationDelay: -i * 1.2 + 's' }}
            />
          </g>
        ))}
      </g>
      <g>
        {nodes.map(([x, y], i) => (
          <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
            {i % 2 === 1 && <circle r="7" fill="#3effc3" opacity=".45" filter={url('glow')} />}
            <circle r={i % 2 === 1 ? 3 : 2} fill={i % 2 === 1 ? '#94ffe1' : '#27a68e'} />
            {i % 4 === 1 && <circle r="6" stroke="#58e9bc" strokeOpacity=".5" />}
          </g>
        ))}
      </g>
      <g transform="translate(307 205)">
        <use
          href={'#' + key('plate')}
          transform="scale(1.2)"
          stroke="#47d9b4"
          opacity=".42"
          strokeDasharray="3 5"
        />
        <use
          href={'#' + key('plate')}
          transform="scale(1.11)"
          fill="#0b4038"
          fillOpacity=".45"
          stroke="#44e3bd"
          opacity=".6"
        />
      </g>
      {[2, 1, 0].map((n) => (
        <g key={n} transform={'translate(307 ' + (109 + 39 * n) + ')'}>
          <path
            d="M-130 1L-130 12Q-130 16 -124 19L-13 75Q0 81 13 75L124 19Q130 16 130 12V1L0 59Z"
            fill={url('side')}
            stroke="#53eecc"
            strokeWidth=".8"
          />
          <path
            d="M-127 16L-13 73Q0 79 13 73L127 16"
            stroke="#29ffce"
            strokeWidth="6"
            filter={url('glow')}
          />
          <path d="M-129 14L-13 73Q0 79 13 73L129 14" stroke="#69ffdd" strokeWidth="1.5" />
          <use
            href={'#' + key('plate')}
            fill={n ? '#0d4842' : url('face')}
            stroke={url('edge')}
            strokeWidth="1.7"
          />
          <use href={'#' + key('plate')} fill={url('mesh')} opacity=".62" />
          <use
            href={'#' + key('plate')}
            transform="scale(.91)"
            stroke="#64ebce"
            strokeWidth=".7"
            opacity=".6"
          />
          {[-1, 1].map((sign) => (
            <g key={sign} transform={'scale(' + sign + ' 1)'}>
              {Array.from({ length: 10 }, (_, i) => (
                <path
                  key={i}
                  d={'M' + (31 + i * 8) + ' ' + (56 - i * 4) + 'v4'}
                  stroke="#88ffe6"
                  strokeWidth="1.7"
                  opacity=".68"
                />
              ))}
            </g>
          ))}
        </g>
      ))}
      <g transform="translate(307 108) scale(1.14 .84)" fill="#bbffeb">
        <path d="M0-39 50-14 0 11-50-14ZM-50 2l10-5L0 17 40-3 50 2 0 27ZM-50 18l10-5L0 33 40 13 50 18 0 43Z" />
      </g>
    </svg>
  )
}
export function Chart({
  points,
  color,
  large = false,
}: {
  points: number[]
  color: string
  large?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const w = large ? 540 : 115,
    h = large ? 112 : 34
  const lo = Math.min(...points),
    hi = Math.max(...points)
  const path = (points.length === 1 ? [...points, ...points] : points)
    .map(
      (p, i) =>
        (i ? 'L' : 'M') +
        ((i * w) / Math.max(points.length - 1, 1)).toFixed(2) +
        ' ' +
        (hi === lo ? h / 2 : 4 + ((hi - p) / (hi - lo)) * (h - 8)).toFixed(2),
    )
    .join('')
  return (
    <svg
      className={large ? 'bigchart' : 'spark'}
      aria-label={points.length + ' observations'}
      role="img"
      viewBox={'0 0 ' + w + ' ' + h}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".24" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + 'V' + h + 'H0Z'} fill={'url(#' + id + ')'} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={large ? 2.4 : 1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
