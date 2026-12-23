import { memo, useMemo, type KeyboardEvent } from 'react'
import type { Bar, Source } from '../../shared/model.ts'
import { useBars } from '../lib/data.ts'
import { prepareBars } from '../charts/studies.ts'
import { unitPrice, signed, timestamp, tone } from '../lib/format.ts'
import type { WallFeed } from './wallModel.ts'
import type { Snapshot } from './wallFeeds.ts'

export function compactColumns(width: number, columns: number) {
  return Math.max(1, Math.min(columns, Math.floor((width + 4) / 124)))
}
export function nextTile(index: number, count: number, columns: number, key: string) {
  switch (key) {
    case 'Home':
      return 0
    case 'End':
      return count - 1
    case 'ArrowRight':
      return Math.min(count - 1, index + 1)
    case 'ArrowLeft':
      return Math.max(0, index - 1)
    case 'ArrowUp':
      return index >= columns ? index - columns : index
    case 'ArrowDown':
      return index + columns < count ? index + columns : index
    default:
      return null
  }
}

const empty: Bar[] = []
function geometry(data: Bar[], count: number) {
  const bars = prepareBars(data).slice(-count)
  if (!bars.length) return null
  const high = Math.max(...bars.map((b) => b.high))
  const low = Math.min(...bars.map((b) => b.low))
  const maxVolume = Math.max(...bars.map((b) => b.volume ?? 0))
  const start = bars[0].open,
    last = bars.at(-1)!
  const y = (v: number) => (high === low ? 43 : 3 + (78 * (high - v)) / (high - low))
  const up: string[] = [],
    down: string[] = [],
    barsUp: string[] = [],
    barsDown: string[] = [],
    volume: string[] = [],
    line: string[] = []
  bars.forEach((b, i) => {
    const x = 4 * i + 2
    const rising = b.close >= b.open
    const top = y(Math.max(b.open, b.close)),
      bottom = y(Math.min(b.open, b.close))
    ;(rising ? up : down).push('M' + x + ' ' + y(b.high) + 'V' + y(b.low))
    ;(rising ? barsUp : barsDown).push('M' + x + ' ' + top + 'V' + Math.max(top + 1, bottom))
    line.push((i ? 'L' : 'M') + x + ' ' + y(b.close))
    if (maxVolume > 0 && b.volume !== null)
      volume.push('M' + x + ' 100V' + (100 - (15 * b.volume) / maxVolume))
  })
  return {
    width: bars.length * 4,
    change: start > 0 ? (last.close / start - 1) * 100 : null,
    close: last.close,
    at: last.time,
    base: y(start),
    count: bars.length,
    up: up.join(''),
    down: down.join(''),
    barsUp: barsUp.join(''),
    barsDown: barsDown.join(''),
    volume: volume.join(''),
    line: line.join(''),
  }
}
const MiniChart = memo(function MiniChart({
  source,
  symbol,
  interval,
  session,
  snapshot,
  count,
  line,
}: Omit<WallFeed, 'key'> & {
  source: Source
  snapshot?: Snapshot
  count: number
  line: boolean
}) {
  // Connected tiles only consume the manually requested, paced grid snapshots.
  const demo = useBars(source, symbol, interval, session, source === 'demo')
  const bars = source === 'demo' ? demo.data?.data : snapshot?.bars
  const plot = useMemo(() => geometry(bars ?? empty, count), [bars, count])
  const message =
    source === 'demo'
      ? demo.error
        ? 'Unavailable'
        : demo.isLoading
          ? 'Loading…'
          : 'No bars'
      : (snapshot?.error ?? (snapshot?.loading ? 'Checking…' : 'Load grid'))
  return (
    <>
      <span className="cw-mini-title">
        <b>{symbol}</b>
        <span>
          {interval}
          {session === 'extended' ? ' EXT' : ''}
        </span>
      </span>
      {plot ? (
        <>
          <svg
            viewBox={'0 0 ' + plot.width + ' 100'}
            preserveAspectRatio="none"
            aria-hidden="true"
            fill="none"
          >
            <path
              d={'M0 ' + plot.base + 'H' + plot.width}
              stroke="var(--muted)"
              opacity=".45"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
            <path d={plot.volume} stroke="var(--blue)" opacity=".58" strokeWidth="2.8" />
            {line ? (
              <path
                d={plot.line}
                vectorEffect="non-scaling-stroke"
                stroke={plot.change !== null && plot.change < 0 ? 'var(--down)' : 'var(--up)'}
                strokeWidth="1.5"
              />
            ) : (
              <>
                <path d={plot.up} stroke="var(--up)" vectorEffect="non-scaling-stroke" />
                <path d={plot.down} stroke="var(--down)" vectorEffect="non-scaling-stroke" />
                <path d={plot.barsUp} stroke="var(--up)" strokeWidth="2.7" />
                <path d={plot.barsDown} stroke="var(--down)" strokeWidth="2.7" />
              </>
            )}
          </svg>
          <span
            className="cw-mini-values"
            title={plot.count + ' bars · close vs first open · ' + timestamp(plot.at)}
          >
            <b>{unitPrice(plot.close)}</b>
            <span className={tone(plot.change)}>{signed(plot.change, '%')}</span>
          </span>
          {source !== 'demo' && <small>Snapshot · {timestamp(snapshot?.at)}</small>}
        </>
      ) : (
        <span className="cw-mini-empty">{message}</span>
      )}
    </>
  )
})

export function WallOverview({
  feeds,
  history,
  loading,
  columns,
  columnLimit,
  source,
  open,
  count,
  line,
}: {
  feeds: WallFeed[]
  history: Map<string, Snapshot>
  loading: string[]
  columns: number
  columnLimit: number
  source: Source
  open: (i: number) => void
  count: number
  line: boolean
}) {
  function keydown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    // Removing a dock can change the available width a second time before
    // the next ResizeObserver delivery. Navigate by the current viewport.
    const viewport = e.currentTarget.parentElement?.parentElement
    const live = viewport?.clientWidth ? compactColumns(viewport.clientWidth, columnLimit) : columns
    const next = nextTile(i, feeds.length, live, e.key)
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined
    el?.focus()
  }
  return (
    <div
      className="cw-overview"
      style={{
        gridTemplateColumns: 'repeat(' + columns + ', minmax(0,1fr))',
        gridTemplateRows:
          'repeat(' +
          Math.ceil(feeds.length / columns) +
          ', minmax(' +
          (source !== 'demo' ? 108 : 87) +
          'px,1fr))',
      }}
    >
      {feeds.map(({ key, symbol, interval, session }, i) => (
        <button
          key={i}
          type="button"
          data-compact-tile={i}
          title={'Expand ' + symbol + ' · ' + interval}
          onClick={() => open(i)}
          onKeyDown={(e) => keydown(e, i)}
        >
          <MiniChart
            {...{ source, symbol, interval, session, count, line }}
            snapshot={
              history.get(key) ?? (loading.includes(key) ? { loading: true, bars: empty } : undefined)
            }
          />
        </button>
      ))}
    </div>
  )
}
