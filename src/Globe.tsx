import { t } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { feature } from 'topojson-client'
import type { Topology, GeometryCollection } from 'topojson-specification'
import atlas from 'world-atlas/land-110m.json'

const rad = Math.PI / 180
const tau = Math.PI * 2
const radius = 300
const { sin, cos } = Math
type Dot = [number, number, number, number]
let dots: Dot[] | undefined

// Sample Natural Earth at equal distances on each parallel. Cache the unit sphere
// so opening the workspace doesn't require another pass over the coastlines.
function continents() {
  if (dots) return dots
  const mask = document.createElement('canvas')
  mask.width = 1440
  mask.height = 720
  const ctx = mask.getContext('2d')!
  const topo = atlas as unknown as Topology<{ land: GeometryCollection }>
  for (const { geometry } of feature(topo, topo.objects.land).features) {
    if (geometry.type !== 'MultiPolygon' && geometry.type !== 'Polygon') continue
    for (const rings of geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry.coordinates) {
      ctx.beginPath()
      for (const ring of rings) {
        ring.forEach(([lon, lat], i) => {
          const x = (180 + lon) * 4,
            y = (90 - lat) * 4
          if (!i) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.closePath()
      }
      ctx.fill('evenodd')
    }
  }
  const pixels = ctx.getImageData(0, 0, 1440, 720).data
  dots = []
  for (let lat = -89; lat < 90; lat += 2.8) {
    const r = cos(lat * rad)
    const n = Math.round((360 * r) / 3.1)
    for (let i = 0; i < n; ++i) {
      const lon = ((i + 0.5) * 360) / n - 180
      if (pixels[(Math.floor((90 - lat) * 4) * 1440 + Math.floor((180 + lon) * 4)) * 4 + 3] > 108) {
        dots.push([
          r * sin(lon * rad),
          -sin(lat * rad),
          r * cos(lon * rad),
          (sin(i * 32 + lat * 454) + 1) * 0.12,
        ])
      }
    }
  }
  return dots
}

// Longitudes and latitudes of the relay illustration's endpoints.
const cities = [
  [-74, 41],
  [2, 49],
  [-46, -23],
  [-122, 38],
  [31, 30],
  [44, -2],
  [-99, 19],
  [14, 57],
]
const paths = [
  [0, 1, 0.57],
  [0, 2, 0.3],
  [1, 4, 0.21],
  [2, 4, 0.41],
  [0, 3, 0.37],
  [6, 0, 0.15],
  [7, 5, 0.56],
  [3, 7, 0.67],
  [6, 2, 0.31],
  [0, 4, 0.24],
  [1, 2, 0.2],
]
const palette = ['#ffcc4566', '#ffcc4588', '#ffcc45aa', '#ffcc45cc', '#ffcc45', '#191622']
const mapColors = ['#eab334', '#ffcb45', '#ffda76', '#ffe39f']

export function Globe() {
  const [paused, setPaused] = useState(false)
  const pause = useRef(false)
  const redraw = useRef<() => void>(() => {})
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current!
    const g = el.getContext('2d')
    if (!g) return
    const ctx = g
    const land = continents()
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0,
      last = 0,
      time = 0,
      visible = true,
      dirty = true
    let mx = 0,
      my = 0,
      x = 0,
      y = 0,
      scroll = 0,
      spin = 0,
      drag = 0
    const layer = el.parentElement!
    const sky = layer.parentElement!
    const buckets = mapColors.map(() => [] as number[])
    function draw() {
      ctx.clearRect(-500, -420, 1000, 840)
      const tilt = rad * (16 - y * 6),
        az = rad * (-28 + spin + x * 6 + 26 * scroll + 7 * sin(time * 0.085))
      const ca = cos(az),
        sa = sin(az),
        ct = cos(tilt),
        st = sin(tilt)
      ctx.save()
      ctx.rotate(-0.19 + 0.04 * x)
      function project(lon: number, lat: number) {
        const a = lon * rad - az,
          b = lat * rad,
          z = cos(b) * cos(a)
        return [radius * cos(b) * sin(a), radius * (z * st - sin(b) * ct), z * ct + sin(b) * st]
      }
      function spot(u: number, v: number, r: number) {
        ctx.fillStyle = '#fff9ea'
        ctx.beginPath()
        ctx.arc(u, v, r, 0, tau)
        ctx.fill()
      }
      ctx.beginPath()
      ctx.ellipse(0, 0, 455, 93, -0.25, Math.PI, tau)
      ctx.lineWidth = 13
      ctx.strokeStyle = '#191622'
      ctx.stroke()
      ctx.save()
      ctx.beginPath()
      ctx.arc(0, 0, radius, 0, tau)
      ctx.fillStyle = '#5132e8'
      ctx.fill()
      ctx.stroke()
      ctx.clip()
      ctx.lineWidth = 3.7
      ctx.strokeStyle = '#b7a6ff40'
      ctx.beginPath()
      for (let i = -180; i < 180; i += 15) {
        for (const parallel of [true, false]) {
          if (parallel && Math.abs(i) >= 90) continue
          let start = true
          const arc = parallel ? 180 : 90
          for (let k = -arc; k <= arc; k += 2) {
            const [u, v, z] = parallel ? project(k, i) : project(i, k)
            if (z < 0) {
              start = true
              continue
            }
            if (start) ctx.moveTo(u, v)
            else ctx.lineTo(u, v)
            start = false
          }
        }
      }
      ctx.stroke()
      for (const bucket of buckets) bucket.length = 0
      for (const [a, b, c, noise] of land) {
        const d = c * ca + a * sa,
          z = d * ct - b * st
        if (z < 0) continue
        const u = a * ca - c * sa,
          v = b * ct + d * st
        const l = Math.max(0, Math.min(3, Math.floor(2 - u - v + noise)))
        buckets[l].push(radius * u, radius * v, 4 + 5.2 * z + noise)
      }
      buckets.forEach((bucket, i) => {
        ctx.fillStyle = mapColors[i]
        ctx.beginPath()
        for (let j = 0; j < bucket.length; j += 3) {
          ctx.moveTo(bucket[j] + bucket[j + 2], bucket[j + 1])
          ctx.arc(bucket[j], bucket[j + 1], bucket[j + 2], 0, tau)
        }
        ctx.fill()
      })
      ctx.restore()
      ctx.beginPath()
      ctx.ellipse(0, 0, 455, 93, -0.25, 0, Math.PI)
      ctx.lineWidth = 42
      ctx.stroke()
      ctx.lineWidth = 19
      ctx.strokeStyle = '#fff9ea'
      ctx.stroke()
      const pins = cities.map(([u, v]) => project(u, v))
      paths.forEach(([from, to, h], i) => {
        const [ax, ay, az] = pins[from],
          [bx, by, bz] = pins[to]
        if (az <= 0 || bz <= 0) return
        ctx.globalAlpha = Math.min(1, az * 6, bz * 6)
        const cx = (ax + bx) * 0.5 + (by - ay) * h * 0.72,
          cy = (ay + by) * 0.5 - Math.abs(bx - ax) * h * 1.28
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.quadraticCurveTo(cx, cy, bx, by)
        ctx.strokeStyle = '#fff9eaab'
        ctx.lineWidth = 4
        ctx.stroke()
        for (let j = 0; j < 6; j++) {
          const t = (time * (0.17 + 0.04 * (i % 3)) + i * 0.414 + 0.35 + j * 0.007) % 1
          const u = (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx,
            v = (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t * t * by
          ctx.fillStyle = palette[j]
          ctx.beginPath()
          ctx.arc(u, v, 1 + j * 2, 0, tau)
          ctx.fill()
        }
      })
      pins.forEach(([u, v, z]) => {
        if (z <= 0) return
        ctx.globalAlpha = Math.min(1, z * 6)
        ctx.strokeStyle = '#191622'
        ctx.lineWidth = 10
        spot(u, v, 15)
        ctx.stroke()
      })
      ctx.restore()
    }
    function animate(now: number) {
      if (!visible || document.hidden) return
      if (!reduce.matches && !pause.current) frame = requestAnimationFrame(animate)
      if (!dirty && now - last < 48) return
      const delta = Math.min(60, now - last)
      last = now
      dirty = false
      if (!reduce.matches && !pause.current) {
        time += delta / 1000
        x += (mx - x) * 0.11
        y += (my - y) * 0.11
        scroll +=
          (Math.min(
            1,
            Math.max(
              -1,
              1 - ((sky.getBoundingClientRect().top + sky.clientHeight / 2) * 2) / innerHeight,
            ),
          ) -
            scroll) *
          0.13
      } else if (reduce.matches) {
        x = y = scroll = 0
      }
      layer.style.translate =
        Math.round(-x * 2) + 'px ' + (scroll * Math.min(6, el.clientWidth * 0.03) - y * 2) + 'px'
      draw()
    }
    function refresh() {
      cancelAnimationFrame(frame)
      dirty = true
      frame = requestAnimationFrame(animate)
    }
    function resize() {
      const scale = (2 * el.clientWidth) / 1000
      el.width = Math.round(1000 * scale)
      el.height = Math.round(840 * scale)
      ctx.setTransform(scale, 0, 0, scale, el.width / 2, el.height / 2)
      refresh()
    }
    function move(e: PointerEvent) {
      if (el.hasPointerCapture(e.pointerId)) {
        spin = ((drag - e.clientX) * 360) / el.clientWidth
        if (reduce.matches || pause.current) refresh()
      } else if (e.pointerType === 'mouse') {
        mx = (e.clientX / innerWidth) * 2 - 1
        my = (e.clientY / innerHeight) * 2 - 1
      }
    }
    function grab(e: PointerEvent) {
      if (e.button !== 0) return
      el.setPointerCapture(e.pointerId)
      drag = e.clientX + (spin * el.clientWidth) / 360
    }
    redraw.current = refresh
    const size = new ResizeObserver(resize)
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      refresh()
    })
    size.observe(el)
    observer.observe(el)
    el.addEventListener('pointerdown', grab)
    window.addEventListener('pointermove', move)
    document.addEventListener('visibilitychange', refresh)
    reduce.addEventListener('change', refresh)
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      observer.disconnect()
      el.removeEventListener('pointerdown', grab)
      window.removeEventListener('pointermove', move)
      document.removeEventListener('visibilitychange', refresh)
      reduce.removeEventListener('change', refresh)
    }
  }, [])
  return (
    <>
      <div className="planet" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      <button
        className="motion"
        aria-label={paused ? t('Resume globe animation') : t('Pause globe animation')}
        onClick={() => {
          pause.current = !paused
          setPaused(!paused)
          redraw.current()
        }}
      >
        {paused ? <Play /> : <Pause />}
      </button>
    </>
  )
}
