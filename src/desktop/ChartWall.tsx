import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Settings2, RotateCcw } from 'lucide-react'
import { OneChart } from '../components/Desk.tsx'
import { GroupPicker } from '../components/GroupPicker.tsx'
import { useStored, type Pane, type Workspace } from '../lib/store.ts'
import type { Quote, Source } from '../../shared/model.ts'
import { time } from '../lib/format.ts'
import { Grip, useBox } from './ChartSizing.tsx'
import { WallOverview, compactColumns } from './WallOverview.tsx'
import { WallSetup } from './WallSetup.tsx'
import {
  dimensions,
  readWall,
  wallConfig,
  splitPair,
  uniqueFeeds,
  wallFeed,
  type Wall,
} from './wallModel.ts'
import { useWallFeeds } from './useWallFeeds.ts'
import './wall.css'

// Keep offscreen chart canvases and subscriptions out of the hot path.
function VisibleTile({
  style,
  label,
  children,
}: {
  style: CSSProperties
  label: string
  children: ReactNode
}) {
  const host = useRef<HTMLDivElement>(null)
  const [shown, show] = useState(false)
  const [focused, focus] = useState(false)
  useLayoutEffect(() => {
    const el = host.current!
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1)
        if (entry && !el.querySelector('.ct-chart[data-screen]')) show(entry.isIntersecting)
      },
      { root: el.parentElement!.parentElement, threshold: 0, rootMargin: '8px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={host}
      data-tile={label}
      className="cw-tile"
      style={style}
      onFocusCapture={() => focus(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false)
      }}
    >
      {shown || focused ? children : <div className="cw-placeholder">{label}</div>}
    </div>
  )
}
interface Props {
  source: Source
  w: Workspace
  quotes: Map<string, Quote>
  rows: string[]
  inspect: (symbol: string, pane: Pane) => void
  close: () => void
}
export function ChartWall({ source, w, quotes, rows, inspect, close }: Props) {
  const [saved, save, failed] = useStored('wall.v1.' + source, (v) => readWall(v, rows))
  const [editing, edit] = useState(false)
  const [overview, fit] = useStored('wall.compact.' + source, (v) => v === true)
  const [line, asLine] = useState(false)
  const [span, extent] = useState(36)
  const resume = useRef<number | null>(null)
  const [expanded, zoom] = useState<number | null>(null)
  const [trial, preview] = useState<Wall | null>(null)
  const main = useRef<HTMLDivElement>(null)
  const { width, height } = useBox(main)
  const config = trial ?? saved.active
  const count = config.columns * config.rows
  const tiles = config.tiles.slice(0, count)
  const feeds = tiles.map((t) => wallFeed(w, t))
  const { loading, history, status, load, stop } = useWallFeeds(feeds, source)
  const stacked = width < 620
  const single = expanded !== null
  const x = dimensions(
    width,
    single || stacked ? [1] : config.widths,
    stacked ? Math.max(width, 1) : 308,
  )
  const y = dimensions(
    height,
    single ? [1] : stacked ? Array.from({ length: count }, () => 1) : config.heights,
    single ? 220 : stacked ? Math.min(425, Math.max(266, height * 0.62)) : 233,
    !stacked,
  )
  const busy = loading.length > 0
  const compact = overview && !single
  useLayoutEffect(() => {
    if (compact && resume.current !== null) {
      main.current?.querySelector<HTMLElement>('[data-compact-tile="' + resume.current + '"]')?.focus()
      resume.current = null
    }
  }, [compact])
  const columns = compactColumns(width, config.columns)
  function update(next: Wall) {
    save({ ...saved, active: next })
  }
  function change(i: number, patch: Partial<Pane>) {
    update({ ...config, tiles: config.tiles.map((t, n) => (n === i ? { ...t, ...patch } : t)) })
  }
  function focus(i: number | null) {
    if (i !== null && overview) resume.current = i
    zoom(i)
    main.current?.scrollTo(0, 0)
  }
  function grips(axis: 'x' | 'y') {
    const horizontal = axis === 'x'
    const key = horizontal ? 'widths' : 'heights'
    const original = saved.active[key]
    const d = horizontal ? x : y
    return d.sizes.slice(1).map((_, i) => {
      const value = (100 * original[i]) / (original[i] + original[i + 1])
      const pose = d.starts[i + 1] - d.gutter
      const next = (v: number) => ({ ...saved.active, [key]: splitPair(original, i, v) })
      return (
        <Grip
          key={axis + i}
          axis={axis}
          label={'Resize grid ' + (horizontal ? 'columns ' : 'rows ') + (i + 1) + ' and ' + (i + 2)}
          value={value}
          min={20}
          max={80}
          range={Math.max(100, d.sizes[i] + d.sizes[i + 1] - (horizontal ? 616 : 466))}
          preview={(v) => preview(v === null ? null : next(v))}
          commit={(v) => update(next(v))}
          style={{
            position: 'absolute',
            ...(horizontal
              ? { left: pose, top: 0, height: y.total, width: d.gutter }
              : { left: 0, top: pose, width: x.total, height: d.gutter }),
          }}
        />
      )
    })
  }
  return (
    <section className="cw" aria-label="Chart grid">
      <div className="cw-tools">
        <button type="button" onClick={() => edit(true)} aria-label="Chart grid setup">
          <Settings2 size={14} />
          {config.columns} × {config.rows}
        </button>
        {!single && (
          <button
            type="button"
            aria-pressed={overview}
            className="cw-selected"
            onClick={() => {
              fit(!overview)
              main.current?.scrollTo(0, 0)
            }}
          >
            Fit grid
          </button>
        )}
        {compact && (
          <>
            <select
              aria-label="Compact chart type"
              value={line ? 'line' : 'candles'}
              onChange={(e) => asLine(e.target.value === 'line')}
            >
              <option value="candles">Candles</option>
              <option value="line">Line</option>
            </select>
            <select
              aria-label="Compact chart bars"
              value={span}
              onChange={(e) => extent(+e.target.value)}
            >
              {[20, 36, 60, 100].map((n) => (
                <option value={n} key={n}>
                  {n} bars
                </option>
              ))}
            </select>
          </>
        )}
        {!compact && !single && !stacked && (
          <button
            type="button"
            title="Equal widths and heights"
            aria-label="Reset grid sizes"
            onClick={() => update(wallConfig({ ...config, widths: [], heights: [] }))}
          >
            <RotateCcw size={14} />
          </button>
        )}
        {single && <button onClick={() => focus(null)}>Show grid</button>}
        {source !== 'demo' ? (
          <>
            {busy ? (
              <button onClick={stop}>Stop refresh</button>
            ) : (
              <>
                <button onClick={() => load(feeds)}>Load grid</button>
                <button onClick={() => load(feeds, true)}>Auto refresh</button>
              </>
            )}
            <span role="status">
              {status ||
                uniqueFeeds(feeds).length +
                  (compact
                    ? ' snapshots · Close vs first open · Select Load grid.'
                    : ' histories · Select Load grid or one tile. Auto refresh waits a minute between batches.')}
            </span>
          </>
        ) : (
          <span>
            {count} simulated charts{compact ? ' · Close vs first open' : stacked ? ' · Stacked' : ''}
          </span>
        )}
        {failed && <strong>Grid storage unavailable</strong>}
        <button className="cw-back" onClick={close}>
          Exit grid
        </button>
      </div>
      <div className="cw-viewport" role="region" aria-label="Scrollable charts" tabIndex={0} ref={main}>
        {compact ? (
          <WallOverview
            {...{ feeds, history, loading, columns, source, line }}
            columnLimit={config.columns}
            count={span}
            open={focus}
          />
        ) : (
          <div className="cw-plane" style={{ height: y.total, width: x.total }}>
            {tiles.map((tile, i) => {
              if (single && expanded !== i) return null
              const feed = feeds[i],
                item = history.get(feed.key)
              const col = stacked || single ? 0 : i % config.columns
              const row = single ? 0 : stacked ? i : Math.floor(i / config.columns)
              const box = {
                width: x.sizes[col],
                height: y.sizes[row],
                left: x.starts[col],
                top: y.starts[row],
              }
              const snapshot =
                source !== 'demo'
                  ? (item ?? {
                      bars: [],
                      loading: loading.includes(feed.key),
                      error: loading.includes(feed.key) ? undefined : 'Load this tile or the full grid.',
                    })
                  : undefined
              return (
                <VisibleTile key={i} label={'Chart ' + (i + 1) + ' · ' + feed.symbol} style={box}>
                  <div className="cw-head">
                    <b>{i + 1}</b>
                    <button
                      title={'Open ' + feed.symbol + ' in Charts'}
                      onClick={() => inspect(feed.symbol, tile)}
                    >
                      {feed.symbol} ↗
                    </button>
                    {source !== 'demo' && (
                      <>
                        <span>{item?.at ? 'Snapshot ' + time(item.at) + ' ET' : 'Snapshot'}</span>
                        <button
                          disabled={busy}
                          aria-label={'Load grid chart ' + (i + 1)}
                          onClick={() => load([feed])}
                        >
                          {item ? 'Refresh' : 'Load'}
                        </button>
                      </>
                    )}
                  </div>
                  <div className="cw-plot">
                    <OneChart
                      pane={tile}
                      symbol={feed.symbol}
                      source={source}
                      quotes={quotes}
                      classic={w.classic}
                      index={1000 + i}
                      expanded={expanded === i}
                      compact={!single}
                      snapshot={snapshot}
                      linkControl={
                        <GroupPicker
                          w={{ ...w, panes: config.tiles }}
                          chart={i}
                          onChange={(group) => change(i, { group, pinned: null })}
                        />
                      }
                      change={(patch) => change(i, patch)}
                      toggleExpand={() => focus(single ? null : i)}
                    />
                  </div>
                </VisibleTile>
              )
            })}
            {!single && !stacked && (
              <>
                {grips('x')}
                {grips('y')}
              </>
            )}
          </div>
        )}
      </div>
      {editing && (
        <WallSetup
          initial={saved}
          w={w}
          close={() => edit(false)}
          apply={(book) => {
            save(book)
            edit(false)
            focus(null)
            preview(null)
          }}
        />
      )}
    </section>
  )
}
