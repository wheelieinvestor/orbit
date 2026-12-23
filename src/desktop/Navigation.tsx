import { useRef, useLayoutEffect } from 'react'
import type { Quote, Source } from '../../shared/model.ts'
import { indices } from '../../shared/symbols.ts'
import type { StageQuote } from '../components/Paper.tsx'
import { quoteIssue } from '../broker/engine.ts'
import { compact, unitPrice, timestamp } from '../lib/format.ts'
import './desktop.css'

export {
  tradeViews,
  analyzeViews,
  scanViews,
  watchViews,
  type TradeView,
  type AnalysisView,
  type ScanView,
  type WatchView,
} from './destinations.ts'

export function Sections<T extends string>({
  items,
  name,
  value,
  choose,
  title,
}: {
  title?: (view: T) => string
  items: readonly T[]
  name: string
  value: T
  choose: (view: T) => void
}) {
  const el = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = el.current
    const current = bar?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!bar || !current) return
    const reveal = () => {
      const box = bar.getBoundingClientRect(),
        target = current.getBoundingClientRect()
      if (target.left < box.left) bar.scrollLeft += target.left - box.left
      else if (target.right > box.right) bar.scrollLeft += target.right - box.right
    }
    reveal()
    const resize = new ResizeObserver(reveal)
    resize.observe(bar)
    resize.observe(current)
    return () => resize.disconnect()
  }, [value])
  return (
    <div
      ref={el}
      className="ws-sections"
      role="group"
      aria-label={name + ' sections'}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
        const i = buttons.indexOf(e.target as HTMLButtonElement)
        const n =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : (i + items.length + (e.key === 'ArrowLeft' ? -1 : 1)) % items.length
        buttons[n]?.focus()
      }}
    >
      {items.map((v) => (
        <button type="button" key={v} aria-pressed={v === value} onClick={() => choose(v)}>
          {title ? title(v) : v}
        </button>
      ))}
    </div>
  )
}

export function Underlying({
  source,
  symbol,
  q,
  asOf,
  stage,
}: {
  source: Source
  symbol: string
  q?: Quote
  asOf: number
  stage: (v: StageQuote) => void
}) {
  const issue = indices.has(symbol)
    ? 'Index values are for reference.'
    : quoteIssue(symbol, q, asOf, source)
  return (
    <section className="ws-underlying" aria-label="Underlying quote">
      <div>
        <small>Underlying</small>
        <strong>{symbol}</strong>
      </div>
      <div>
        <small>{q?.closeDate ? 'Close' : 'Last'}</small>
        <strong>{unitPrice(q?.last)}</strong>
      </div>
      {(['bid', 'ask'] as const).map((side) => {
        const price = q?.[side]
        const trade = side === 'bid' ? 'sell' : 'buy'
        return (
          <button
            key={side}
            disabled={!!issue || !price}
            className={'ws-' + side}
            title={
              issue ??
              'Stage a paper ' +
                trade +
                ' limit · ' +
                timestamp(side === 'bid' ? q?.bidTime : q?.askTime)
            }
            aria-label={'Stage ' + symbol + ' paper ' + trade + ' at ' + side}
            onClick={() => {
              if (!issue && price) stage({ symbol, side: trade, price })
            }}
          >
            <small>
              {side === 'bid' ? 'Bid' : 'Ask'} × {compact(side === 'bid' ? q?.bidSize : q?.askSize)}
            </small>
            <strong>{unitPrice(price)}</strong>
          </button>
        )
      })}
      {(
        [
          ['Open', unitPrice(q?.open)],
          ['High', unitPrice(q?.high)],
          ['Low', unitPrice(q?.low)],
          ['Volume', compact(q?.volume)],
        ] as const
      ).map(([label, v]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{v}</strong>
        </div>
      ))}
      <span title={issue ?? 'Choose a bid or ask to stage a simulated share order.'}>
        {issue ?? 'Paper orders only'}
      </span>
    </section>
  )
}
