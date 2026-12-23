import { compact, time } from '../lib/format.ts'
import { delta, sizeOf, type Flow, type Volume } from './depthFlow.ts'

export interface Display {
  floor: number
  dots: number
  volume: boolean
  cvd: 'net' | 'split' | 'off'
  brightness: number
}

export const axis = 84
export const show = (n: number) => time(n / 1000)
export const stamp = (n: number) => show(n) + '.' + String(n % 1000).padStart(3, '0')
const digits = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
const counts = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 })
export const quote = (n: number) => digits.format(n)
export const amount = (n: number) => counts.format(n)
export const label = (n: number) => (Math.abs(n) >= 10000 ? compact(n) : amount(n))

function layout(h: number, display: Display) {
  const top = 9,
    bottom = h - 22
  const vol = display.volume ? Math.max(40, Math.min(88, Math.round(h * 0.15))) : 0
  const cvd = display.cvd !== 'off' ? Math.max(55, Math.min(132, Math.round(h * 0.21))) : 0
  const bars = bottom - cvd - vol
  return { top, bottom, bars, sub: bars + vol, height: bars - top - 7 }
}

export function priceAt(h: number, mouseY: number, display: Display, flow: Flow) {
  const { top, height } = layout(h, display)
  if (mouseY < top || mouseY > top + height) return
  const { lo, hi, step } = flow.chart
  const raw = hi - ((hi - lo) * (mouseY - top)) / height
  // Anchor the price grid to an actual displayed quote, including sub-cent FX.
  const p = flow.chart.columns[0].bids[0][0]
  return Number((p + Math.round((raw - p) / step) * step).toFixed(8))
}
const palette = { buy: '#41d7a0', sell: '#ff716c', unknown: '#e6c06d' }
const colors = ['buy', 'sell', 'unknown'] as const

export function paint(
  el: HTMLCanvasElement,
  flow: Flow,
  hover: number | undefined,
  price: number | undefined,
  display: Display,
) {
  const g = el.getContext('2d')
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1))
  const { clientWidth: w, clientHeight: h } = el
  if (!g || w < 120 || h < 180) return
  if (el.width !== Math.round(w * dpr)) el.width = Math.round(w * dpr)
  if (el.height !== Math.round(h * dpr)) el.height = Math.round(h * dpr)
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const { columns, lo, hi, step, peak } = flow.chart
  const { top, bottom, bars, sub, height } = layout(h, display)
  const right = w - axis
  const y = (price: number) => top + ((hi - price) * height) / (hi - lo)
  const cell = right / columns.length
  const x = (i: number) => (i + 0.5) * cell
  const row = Math.max(1, Math.min(22, (step * height) / (hi - lo)))
  g.fillStyle = '#111315'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#15191d'
  g.fillRect(0, bars, w, bottom - bars)
  g.font = '11px ui-monospace, Menlo, monospace'
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  const tick = Math.max(1, Math.ceil((hi - lo) / step / Math.max(2, Math.floor(height / 37)))) * step
  for (let p = Math.ceil(lo / tick) * tick; p < hi; p += tick) {
    const cy = y(p)
    g.fillStyle = '#272b2e'
    g.fillRect(0, cy, right, 1)
    g.fillStyle = '#a5afb6'
    g.fillText(quote(p), right + 6, cy, axis - 10)
    if (p + tick <= p) break
  }
  for (
    let i = 0;
    i < columns.length;
    i += Math.max(1, Math.ceil(columns.length / Math.max(1, Math.floor(right / 92))))
  ) {
    g.fillStyle = '#282f34'
    g.fillRect(x(i), 0, 1, bottom)
    g.fillStyle = '#a5afb6'
    g.fillText(show(columns[i].at), Math.max(2, Math.min(right - 54, x(i) - 20)), h - 11)
  }
  g.save()
  g.beginPath()
  g.rect(0, 0, right, bars)
  g.clip()
  for (const side of ['bids', 'asks'] as const) {
    g.fillStyle = side === 'bids' ? '#229b7a' : '#cb493d'
    for (let i = 0; i < columns.length; i++) {
      for (const [p, size] of columns[i][side]) {
        if (size < display.floor) continue
        g.globalAlpha = Math.min(0.98, display.brightness * (0.06 + 0.87 * Math.sqrt(size / peak)))
        g.fillRect(i * cell, y(p) - row / 2, cell + 0.3, row + 0.12)
      }
    }
    g.globalAlpha = 1
    g.lineWidth = 1.25
    g.strokeStyle = side === 'bids' ? '#51f5aa' : '#ff8a80'
    g.beginPath()
    columns.forEach((c, i) => {
      const cy = y(c[side][0][0])
      if (!i) g.moveTo(0, cy)
      else g.lineTo(i * cell, cy)
      g.lineTo((i + 1) * cell, cy)
    })
    g.stroke()
  }
  if (display.dots)
    flow.samples.forEach(({ dots }, i) => {
      for (const [p, v] of dots) {
        const total = sizeOf(v)
        const r = Math.min(14, display.dots * (1.6 + Math.sqrt(total) * 0.27))
        let angle = -Math.PI / 2
        for (const side of colors) {
          if (!v[side]) continue
          const end = angle + (Math.PI * 2 * v[side]) / total
          g.beginPath()
          g.moveTo(x(i), y(p))
          g.arc(x(i), y(p), r, angle, end)
          g.closePath()
          g.fillStyle = palette[side]
          g.fill()
          angle = end
        }
        g.beginPath()
        g.arc(x(i), y(p), r, 0, Math.PI * 2)
        g.lineWidth = 0.8
        g.strokeStyle = '#0b1115'
        g.stroke()
      }
    })
  g.restore()

  if (display.volume) {
    const maxVol = Math.max(...flow.samples.map((s) => sizeOf(s.bar)))
    if (maxVol)
      flow.samples.forEach(({ bar }, i) => {
        let base = sub - 2
        for (const side of colors) {
          if (!bar[side]) continue
          const height = (bar[side] * (sub - bars - 5)) / maxVol
          g.fillStyle = palette[side]
          g.fillRect(i * cell, base - height, Math.max(0.65, cell - 1), height)
          base -= height
        }
      })
    g.fillStyle = '#b2bdc3'
    g.fillText('Volume', right + 6, bars + 11)
    g.fillText(maxVol ? label(maxVol) : '—', right + 6, sub - 11, axis - 10)
  }

  if (display.cvd !== 'off') {
    const split = display.cvd === 'split'
    const sum = flow.samples.map((s) => s.cumulative)
    const high = Math.max(0, ...sum.map((v) => (split ? v.buy : delta(v))))
    const low = Math.min(0, ...sum.map((v) => (split ? -v.sell : delta(v))))
    const ordinate = (value: number) =>
      sub + 9 + (bottom - sub - 18) * (high === low ? 0.5 : (high - value) / (high - low))
    g.fillStyle = '#47535e'
    g.fillRect(0, ordinate(0), right, 1)
    const hasClassified = sum.some((s) => s.buy || s.sell)
    const line = (read: (v: Volume) => number, color: string) => {
      g.strokeStyle = color
      g.lineWidth = 1.6
      g.beginPath()
      let started = false
      sum.forEach((v, i) => {
        if (flow.reset != null && columns[i].at < flow.reset) return
        const val = ordinate(read(v))
        if (started) {
          g.lineTo(i * cell, ordinate(read(sum[i - 1])))
          g.lineTo(i * cell, val)
        } else g.moveTo(i * cell, val)
        started = true
        g.lineTo((i + 1) * cell, val)
      })
      g.stroke()
    }
    if (hasClassified) {
      if (split) {
        line((v) => v.buy, palette.buy)
        line((v) => -v.sell, palette.sell)
      } else line(delta, '#7dc5ff')
    } else {
      g.fillStyle = '#a5afb6'
      g.fillText('No classified prints', 6, sub + 12, right - 12)
    }
    g.fillStyle = '#b2bdc3'
    g.fillText(split ? 'Buy / sell' : 'Est. CVD', right + 6, (bottom + sub) / 2)
    g.fillText(hasClassified ? label(high) : '—', right + 6, sub + 10, axis - 10)
    g.fillText(hasClassified ? label(low) : '—', right + 6, bottom - 10, axis - 10)
  }

  const reset = flow.reset
  if (reset != null && reset >= columns[0].at) {
    const index = columns.findIndex((c) => c.at >= reset)
    if (index >= 0) {
      g.fillStyle = '#e6c06d'
      g.fillRect((index + 1) * cell - 1, 0, 1, bottom)
      g.fillText('Reset', Math.max(5, (index + 1) * cell - 43), 13)
    }
  }

  g.fillStyle = '#454e55'
  g.fillRect(right, 0, 1, bottom)
  for (const p of [bars, sub, bottom]) g.fillRect(0, p, w, 1)
  if (hover !== undefined && hover < columns.length) {
    g.fillStyle = '#fff1'
    g.fillRect(hover * cell, 0, cell, bottom)
    g.strokeStyle = '#e1ebf1'
    g.setLineDash([4, 3])
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x(hover), 0)
    g.lineTo(x(hover), bottom)
    if (price != null) {
      const p = Math.max(9, Math.min(y(price), bars - 9))
      g.moveTo(0, p)
      g.lineTo(right, p)
      g.fillStyle = '#d7e3eb'
      g.fillRect(right, p - 9, axis, 18)
      g.fillStyle = '#101c25'
      g.fillText(quote(price), right + 6, p, axis - 10)
    }
    g.stroke()
    const left = Math.max(0, Math.min(right - 89, x(hover) - 44))
    g.fillStyle = '#d7e3eb'
    g.fillRect(left, bottom, 89, 22)
    g.fillStyle = '#101c25'
    g.fillText(stamp(columns[hover].at), left + 4, h - 11)
  }
}
