import { t } from './i18n'
import { useId } from 'react'
import mark from './brand.svg?inline'

export function Brand({ size = 36 }: { size?: number }) {
  return <img src={mark} width={Math.round(size * 1.4)} height={size} alt="" />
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
      aria-label={t('{n} observations', { n: points.length })}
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
