import { tradingDay } from '../../shared/sessions.ts'
import type { Print, StreamEvent } from '../../shared/stream.ts'
import { snapshot, type Frame } from './depthModel.ts'

// Separate the observed event window from the much smaller UI tape. No socket,
// account, or persistence of its own. A new stream starts a new capture.
export const frameCap = 4096
export const printCap = 16384
export const maxDepthAge = 30000
export interface DepthHistory {
  frames: Frame[]
  trades: Print[]
  trimmed: boolean
  fault?: 'stale' | 'future'
  epoch: number
  printsBlocked: boolean
}

const empty = (epoch: number, fault?: DepthHistory['fault']): DepthHistory => ({
  frames: [],
  trades: [],
  trimmed: false,
  fault,
  epoch,
  printsBlocked: false,
})

export class DepthCapture {
  private state = empty(0)
  private packet = 0
  private seen = new Set<string>()
  private listeners = new Set<() => void>()
  constructor(private symbol: string) {}
  get = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private publish(state: DepthHistory) {
    this.state = state
    for (const fn of this.listeners) fn()
  }
  private reset(epoch: number, fault?: DepthHistory['fault']) {
    this.seen.clear()
    this.packet = 0
    return empty(epoch + 1, fault)
  }
  clear() {
    this.publish(this.reset(this.state.epoch))
  }
  expire(now = Date.now()) {
    const last = this.state.frames.at(-1)
    if (!last) return
    if (now - last.at > maxDepthAge || last.at > now + 1000) {
      this.publish(this.reset(this.state.epoch, last.at > now ? 'future' : 'stale'))
    }
  }
  receive(events: readonly StreamEvent[], now = Date.now()) {
    if (!events.some((e) => e.type === 'depth' || e.type === 'issue' || e.type === 'print')) return
    let next = { ...this.state, frames: this.state.frames.slice(), trades: this.state.trades.slice() }
    let dirty = false
    for (const e of events) {
      if (!('symbol' in e) || e.symbol !== this.symbol) continue
      const last = next.frames.at(-1)
      if (e.type === 'issue') {
        if (e.feed === 'top') continue
        next = this.reset(next.epoch)
        if (e.feed === 'prints') {
          next.printsBlocked = true
          if (last) next.frames.push(last)
        }
      } else if (e.type === 'depth') {
        // Venue-only messages update a separate table and have no price ladder.
        if (!e.levels || !Number.isSafeInteger(e.at) || e.at < this.packet) continue
        const frame = snapshot(e, this.symbol)
        if (last && (e.time ?? e.at) < last.at) continue
        if (!frame) next = this.reset(next.epoch)
        else if (frame.at > now + 1000 || e.at > now + 1000) next = this.reset(next.epoch, 'future')
        else if (now - frame.at > maxDepthAge || now - e.at > maxDepthAge)
          next = this.reset(next.epoch, 'stale')
        else {
          if (
            last &&
            (frame.at - last.at > maxDepthAge ||
              (Math.floor(frame.at / 60000) !== Math.floor(last.at / 60000) &&
                tradingDay(frame.at / 1000) !== tradingDay(last.at / 1000)))
          ) {
            next = this.reset(next.epoch)
          }
          next.fault = undefined
          this.packet = e.at
          next.frames.push(frame)
        }
      } else if (e.type === 'print') {
        if (
          !e.sequence ||
          this.seen.has(e.sequence) ||
          !Number.isSafeInteger(e.time) ||
          e.time > now + 1000 ||
          now - e.time > maxDepthAge ||
          !Number.isFinite(e.price) ||
          !Number.isFinite(e.size) ||
          e.price <= 0 ||
          e.size <= 0 ||
          (next.frames.length && e.time < next.frames[0].at)
        )
          continue
        if (next.printsBlocked) {
          // Do not bridge an interruption in print permission with cumulative totals.
          next = this.reset(next.epoch)
          if (last) next.frames.push(last)
        }
        this.seen.add(e.sequence)
        next.trades.push(e)
        dirty = true
      } else continue
    }
    if (next.frames.length > frameCap) {
      next.frames = next.frames.slice(-frameCap)
      next.trimmed = true
    }
    if (dirty) next.trades.sort((a, b) => a.time - b.time)
    const start = next.frames[0]?.at ?? now - maxDepthAge
    let drop = Math.max(0, next.trades.length - printCap)
    if (drop && next.trades[drop - 1].time >= start) next.trimmed = true
    while (drop < next.trades.length && next.trades[drop].time < start) drop++
    if (drop) {
      for (const t of next.trades.splice(0, drop)) this.seen.delete(t.sequence)
    }
    this.publish(next)
  }
}
