import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Blocks, LayoutGrid } from 'lucide-react'
import { compact, price, signed, timestamp, tone } from '../lib/format.ts'
import { useStored } from '../lib/store.ts'
import { coverage, companyOf, groupOf, type DiscoveryProps } from './market.ts'
import { groupBy, groupedLabel, industrySymbols, type MapGroup } from './industry.ts'
import { useIndustries } from './useIndustries.ts'
import IndustryDialog from './IndustryDialog.tsx'
import { mapLayout, sizeNotes, sizes, tileColor, type Box, type Sizing } from './treemap.ts'
import { OpenActions, Scope, Snapshot } from './Shared.tsx'

function position(box: Box): CSSProperties {
  return { left: box.x, top: box.y, width: box.width, height: box.height }
}
function parseView(raw: unknown) {
  const item = raw as { scope?: string; mode?: Sizing; grouped?: boolean; group?: MapGroup } | null
  return {
    scope: typeof item?.scope === 'string' ? item.scope.slice(0, 36) : '',
    mode: item?.mode && Object.hasOwn(sizes, item.mode) ? item.mode : ('move' as Sizing),
    group:
      item?.group && groupBy.includes(item.group)
        ? item.group
        : item?.grouped === false
          ? ('none' as const)
          : ('category' as const),
  }
}
export function MarketWatch(props: DiscoveryProps) {
  return <MapBody key={props.source} {...props} />
}
function MapBody(props: DiscoveryProps) {
  const { quotes, universe, lists, selected, source, onSelect, onOpen } = props
  const [{ scope, mode, group }, setView, failed] = useStored('market-map.' + source, parseView)
  const grouped = group !== 'none'
  const [classify, setClassify] = useState(false)
  const industries = useIndustries(source)
  const groupName = {
    category: 'Categories',
    sector: 'Sector',
    industry: 'Industry',
    none: 'Ungrouped',
  }[group]
  const [hover, setHover] = useState('')
  const viewport = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = viewport.current!
    const measure = () => {
      const width = el.clientWidth,
        height = el.clientHeight
      setSize((prior) => (prior.width === width && prior.height === height ? prior : { width, height }))
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  const { rows, total, missingList } = useMemo(
    () => coverage({ quotes, universe, lists }, scope),
    [quotes, universe, lists, scope],
  )
  // Give weighted tiles a larger canvas on touch screens without altering their relative weights.
  const areaPerSymbol = (grouped ? 3530 : 2750) * (props.phone ? 1.85 : 1)
  const plotHeight = Math.max(
    height,
    Math.min(1900, Math.ceil((rows.length * areaPerSymbol) / Math.max(width, 1))),
  )
  const layout = useMemo(
    () =>
      mapLayout(
        rows,
        width,
        plotHeight,
        mode,
        grouped,
        group === 'sector' || group === 'industry'
          ? (symbol) => groupedLabel(industries, symbol, group)
          : groupOf,
      ),
    [rows, width, plotHeight, mode, grouped, group, industries],
  )
  const visible = layout.flatMap((group) => group.tiles.map((tile) => tile.value))
  const up = visible.filter((row) => row.pct !== null && row.pct > 0).length
  const down = visible.filter((row) => row.pct !== null && row.pct < 0).length
  const neutral = visible.length - up - down
  const focused =
    visible.find((row) => row.symbol === hover) ??
    visible.find((row) => row.symbol === selected) ??
    visible[0]
  return (
    <section
      className="dc-root"
      aria-label="Market heat map"
      onMouseLeave={() => setHover('')}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHover('')
      }}
    >
      <div className="dc-header dc-map-header">
        <div className="dc-top">
          <Scope {...props} scope={scope} onScope={(scope) => setView((old) => ({ ...old, scope }))} />
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label="Group heat map by category, sector or industry"
            title={'Group heat map · ' + groupName}
            onClick={() => setClassify(true)}
          >
            {grouped ? <Blocks size={15} /> : <LayoutGrid size={15} />}
            <span className="dc-wide">{groupName}</span>
          </button>
          <span className="dc-flex" />
          <label title={sizeNotes[mode]}>
            Size
            <select
              value={mode}
              aria-label="Tile size"
              onChange={(e) => setView((old) => ({ ...old, mode: e.target.value as Sizing }))}
            >
              {Object.entries(sizes).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="dc-map-breadth">
          <strong>{visible.length} shown</strong>
          <span className="dc-positive">{up} up</span>
          <span className="dc-negative">{down} down</span>
          {!!neutral && <span>{neutral} flat / n.a.</span>}
          <span className="dc-flex" />
          <div className="dc-legend" aria-label="Color indicates day change percentage">
            <span>−3%</span>
            {[-3, -2, -1, 0, 1, 2, 3].map((item) => (
              <i key={item} style={{ background: tileColor(item) }} />
            ))}
            <span>+3%</span>
          </div>
        </div>
      </div>
      <div ref={viewport} className="dc-map-viewport">
        {visible.length ? (
          <div className="dc-map" style={{ height: plotHeight }}>
            {layout.map((group) => (
              <div key={group.name} style={position(group.box)} className="dc-group">
                {group.showTitle && (
                  <div className="dc-group-name" title={group.name}>
                    {group.name}
                  </div>
                )}
                {group.tiles.map(({ value: row, box }) => {
                  const { symbol, pct } = row
                  const label = pct === null ? 'N/A' : signed(pct, '%')
                  const info =
                    symbol +
                    ' · ' +
                    companyOf(symbol) +
                    ' · ' +
                    price(row.last) +
                    ' · ' +
                    label +
                    ' · Vol ' +
                    compact(row.volume) +
                    ' · ' +
                    timestamp(row.lastTime) +
                    (grouped ? ' · ' + group.name : '')
                  const both = box.height > 32 && box.width >= Math.max(label.length * 5.2 + 3, 40)
                  const size = Math.min(
                    (box.width - 3) / (symbol.length * 0.78 + 0.15),
                    box.height * (both ? 0.36 : 0.61),
                  )
                  return (
                    <button
                      key={symbol}
                      type="button"
                      className="dc-tile"
                      aria-label={info}
                      title={info}
                      style={{ ...position(box), backgroundColor: tileColor(pct) }}
                      aria-pressed={selected === symbol}
                      onMouseEnter={() => setHover(symbol)}
                      onFocus={() => setHover(symbol)}
                      onClick={() => onSelect(symbol)}
                      onDoubleClick={() => onOpen(symbol, 'Charts')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.shiftKey) {
                          e.preventDefault()
                          onOpen(symbol, 'Charts')
                        }
                      }}
                    >
                      <strong
                        style={{ fontSize: `min(var(--dc-symbol-limit), ${Math.max(6, size)}px)` }}
                      >
                        {symbol}
                      </strong>
                      {both && (
                        <span
                          style={{
                            fontSize: `min(var(--dc-value-limit), ${Math.min(
                              box.height * 0.28,
                              box.width / (0.64 * label.length + 1),
                            )}px)`,
                          }}
                        >
                          {label}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        ) : (
          <div className="dc-empty" role="status">
            {missingList
              ? 'This watchlist is unavailable. Choose another universe.'
              : props.loading
                ? 'Loading quotes…'
                : props.error ||
                  (!rows.length
                    ? 'No covered quotes for this list.'
                    : 'No symbols have this measurement. Select equal tiles.')}
          </div>
        )}
      </div>
      {focused && (
        <div className="dc-detail">
          <strong>{focused.symbol}</strong>
          <span className="dc-company">{companyOf(focused.symbol)}</span>
          <b>{price(focused.last)}</b>
          <span className={'dc-' + tone(focused.pct)}>{signed(focused.pct, '%')}</span>
          <span className="dc-detail-vol">Vol {compact(focused.volume)}</span>
          <span className="dc-flex" />
          <OpenActions symbol={focused.symbol} onOpen={onOpen} />
        </div>
      )}
      <div className="dc-foot">
        <span title={sizeNotes[mode]}>
          {mode === 'move'
            ? 'Area · 1 + |day %|, max 7'
            : mode === 'volume'
              ? 'Area by √volume'
              : 'Equal weight'}{' '}
          · Color by day %
        </span>
        <Snapshot {...props} covered={rows.length} total={total} failed={failed} />
      </div>
      {classify && (
        <IndustryDialog
          source={source}
          symbols={industrySymbols(props, scope)}
          close={() => setClassify(false)}
          lists={lists}
          onSaveList={props.onSaveList}
        >
          <label>
            Map grouping
            <select
              value={group}
              onChange={(e) => {
                const next = groupBy.find((key) => key === e.target.value)
                if (next) setView((old) => ({ ...old, group: next }))
              }}
            >
              <option value="category">Market categories</option>
              <option value="sector">Sector</option>
              <option value="industry">Industry</option>
              <option value="none">No grouping</option>
            </select>
          </label>
        </IndustryDialog>
      )}
    </section>
  )
}
