import { useMemo, useState } from 'react'
import { indices } from '../../shared/symbols.ts'
import { Scope, Snapshot } from '../discovery/Shared.tsx'
import IndustryDialog from '../discovery/IndustryDialog.tsx'
import { useIndustries } from '../discovery/useIndustries.ts'
import { industrySymbols } from '../discovery/industry.ts'
import { companyOf, coverage, type DiscoveryProps, type Row } from '../discovery/market.ts'
import { compact, signed, tone, unitPrice, time } from '../lib/format.ts'

import { QuoteColumns } from '../components/QuoteColumns.tsx'
import { QuoteExport } from './QuoteExport.tsx'
import { useStored, type WatchField } from '../lib/store.ts'
import { watchLabel, watchTone, watchText, watchValue, fieldName } from '../lib/watchlists.ts'
import { exportQuoteNumbers, type CustomQuote } from '../strategy/quoteCells.ts'
import { tileColor } from '../discovery/treemap.ts'
import { quoteViews, readQuoteLayout, type QuoteSort } from '../lib/quoteColumns.ts'
import './marketList.css'

interface MarketProps extends DiscoveryProps {
  view: 'Quotes' | 'Index Watch'
  activeList: string
  customQuote?: CustomQuote
  onOpenFormula?: (symbols: string[]) => void
}

export function MarketList(props: MarketProps) {
  return props.view === 'Quotes' ? (
    <QuoteList key={props.source} {...props} />
  ) : (
    <IndexList key={props.source} {...props} />
  )
}

function compare(a: Row, b: Row, by: keyof Row, ascending: boolean) {
  const x = a[by],
    y = b[by]
  if (x === y) return a.symbol.localeCompare(b.symbol)
  if (x === null) return 1
  if (y === null) return -1
  return (x < y ? -1 : 1) * (ascending ? 1 : -1)
}
function IndexList(props: MarketProps) {
  const [scope, change] = useState(props.activeList)
  const [by, sort] = useState<keyof Row>('pct')
  const [ascending, asc] = useState(false)
  const [filter, search] = useState('')
  const [style, setStyle] = useState<'bars' | 'range'>('bars')
  const { rows, total } = coverage(props, scope)
  const shown = rows
    .filter((r) =>
      (r.symbol + ' ' + companyOf(r.symbol)).toLowerCase().includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) => compare(a, b, by, ascending))
  const moving = shown.filter((r): r is Row & { pct: number } => r.pct !== null)
  const gainers = moving.filter((r) => r.pct > 0).length,
    losers = moving.filter((r) => r.pct < 0).length
  const avg = moving.length ? moving.reduce((sum, r) => sum + r.pct, 0) / moving.length : null
  const extent = Math.max(0.01, ...moving.map((r) => Math.abs(r.pct)))
  const jump = (r: Row) => (
    <button className="ws-link" title={companyOf(r.symbol)} onClick={() => props.onSelect(r.symbol)}>
      {r.symbol}
    </button>
  )
  const order = (key: keyof Row) => {
    asc(by === key ? !ascending : key === 'symbol')
    sort(key)
  }
  return (
    <section className="ws-market" aria-label={props.view}>
      <div className="ws-compact">
        <Scope scope={scope} lists={props.lists} universe={props.universe} onScope={change} />
        <input
          type="search"
          aria-label="Filter displayed symbols"
          placeholder="Filter symbols"
          value={filter}
          maxLength={60}
          onChange={(e) => search(e.target.value)}
        />

        <select
          aria-label="Index Watch metric"
          value={style}
          onChange={(e) => setStyle(e.target.value === 'range' ? 'range' : 'bars')}
        >
          <option value="bars">Day change</option>
          <option value="range">Day range</option>
        </select>
        <button onClick={() => order('pct')}>
          {by === 'pct' && ascending ? 'Laggards first' : 'Leaders first'}
        </button>
        <Snapshot {...props} covered={rows.length} total={total} />
      </div>
      <div className="ws-breadth">
        <div>
          Advancing <b className="positive">{gainers}</b>
        </div>
        <div>
          Unchanged <b>{moving.length - gainers - losers}</b>
        </div>
        <div>
          Declining <b className="negative">{losers}</b>
        </div>
        <div>
          Equal-weight move <b className={tone(avg)}>{signed(avg, '%')}</b>
        </div>
        {moving.length > 0 && (
          <div className="ws-stacked" aria-hidden="true">
            <i style={{ width: (100 * gainers) / moving.length + '%' }} />
            <i style={{ width: (100 * losers) / moving.length + '%' }} />
          </div>
        )}
      </div>
      <div className="ws-table-wrap">
        {!shown.length ? (
          <p className="ws-progress">
            {props.loading ? 'Loading prices…' : 'No priced symbols match this selection.'}
          </p>
        ) : (
          <div className="ws-ranges">
            {shown.map((r) => {
              const q = props.quotes.get(r.symbol)!
              const pos =
                q.low != null && q.high != null && q.high > q.low && r.last >= q.low && r.last <= q.high
                  ? (100 * (r.last - q.low)) / (q.high - q.low)
                  : null
              return (
                <div key={r.symbol} className="ws-range-row" data-active={r.symbol === props.selected}>
                  {jump(r)}
                  <span>{unitPrice(r.last)}</span>
                  <button
                    aria-label={'Open ' + r.symbol + ' chart'}
                    className="ws-range-bar"
                    onClick={() => props.onOpen(r.symbol, 'Charts')}
                    title={
                      style === 'bars'
                        ? signed(r.pct, '%')
                        : 'Low ' + unitPrice(q.low) + ' · High ' + unitPrice(q.high)
                    }
                  >
                    {style === 'bars' ? (
                      r.pct === null ? (
                        '—'
                      ) : (
                        <i
                          className={tone(r.pct)}
                          style={{
                            width: (Math.abs(r.pct) / extent) * 49 + '%',
                            left: r.pct >= 0 ? '50%' : 50 + (r.pct / extent) * 49 + '%',
                          }}
                        />
                      )
                    ) : pos === null ? (
                      '—'
                    ) : (
                      <em style={{ left: pos + '%' }} />
                    )}
                  </button>
                  <span className={tone(r.pct)}>{signed(r.pct, '%')}</span>
                  <span>{compact(r.volume)}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
      <div className="ws-legend">
        Selected symbols · Equal weight among priced moves ·{shown.length} rows ·{' '}
        {shown.filter((r) => indices.has(r.symbol)).length} indices · {total - rows.length} unpriced
      </div>
    </section>
  )
}

const labelOrder = new Intl.Collator('en-US', { numeric: false })

function QuoteList(props: MarketProps) {
  const { source, phone, quotes, customQuote, onOpenFormula } = props
  const exported = useMemo(() => exportQuoteNumbers(customQuote), [customQuote])
  const [scope, change] = useState(props.activeList)
  const [filter, search] = useState('')
  const [editing, edit] = useState(false)
  const [classify, openIndustry] = useState(false)
  const [displayLabels, showLabels] = useState(false)
  const industries = useIndustries(source)
  const [layout, save, failed] = useStored('quote-layout.' + source, (raw) =>
    readQuoteLayout(raw, phone),
  )
  const { columns, view } = layout
  const closed = !!props.closeDate
  const keys: QuoteSort[] = customQuote ? ['symbol', 'custom', ...columns] : ['symbol', ...columns]
  const sort = keys.includes(layout.sort) ? layout.sort : columns[0]
  const ascending = layout.ascending
  const order = (key: QuoteSort) =>
    save({ ...layout, sort: key, ascending: key === sort ? !ascending : key === 'symbol' })
  const head = (key: QuoteSort) =>
    key === 'symbol'
      ? 'Symbol'
      : key === 'custom'
        ? (customQuote?.label ?? 'Custom')
        : key === 'lastTime'
          ? 'Trade time'
          : key === 'spreadPct'
            ? 'Spread %'
            : watchLabel(key, closed)
  const title = (key: QuoteSort) =>
    key === 'symbol' || key === 'custom' ? head(key) : fieldName(key, closed)
  const { rows, total } = coverage(props, scope)
  const needle = filter.trim().toLowerCase()
  const shown = rows
    .filter((r) => (r.symbol + ' ' + companyOf(r.symbol)).toLowerCase().includes(needle))
    .map((r) => {
      const q = quotes.get(r.symbol)!
      const custom = customQuote?.values.get(r.symbol)
      const sortValue =
        sort === 'symbol' ? r.symbol : sort === 'custom' ? (custom?.value ?? null) : watchValue(sort, q)
      return { r, q, custom, sortValue }
    })
    .sort((a, b) => {
      const x = a.sortValue,
        y = b.sortValue
      if (x === y) return a.r.symbol.localeCompare(b.r.symbol)
      if (x === null) return 1
      if (y === null) return -1
      if (sort === 'custom' && typeof x === 'string' && typeof y === 'string')
        return labelOrder.compare(x, y) * (ascending ? 1 : -1) || a.r.symbol.localeCompare(b.r.symbol)
      return (x < y ? -1 : 1) * (ascending ? 1 : -1)
    })
  const cell = (item: (typeof shown)[number], key: Exclude<QuoteSort, 'symbol'>) => {
    const { q, custom } = item
    if (key === 'custom') {
      const hint = title(key) + (custom ? ' · ' + custom.value : ' · Unavailable')
      return (
        <span data-field="custom" title={hint} style={custom?.style}>
          {custom?.text ?? '—'}
        </span>
      )
    }
    const v = watchValue(key, q)
    const label = key === 'lastTime' && q.closeDate ? q.closeDate : watchText(key, v)
    const stamp =
      key === 'bid' || key === 'bidSize'
        ? q.bidTime
        : key === 'ask' || key === 'askSize'
          ? q.askTime
          : null
    const hint =
      title(key) +
      (stamp && v !== null ? ' · ' + time(stamp) + ' ET' : v !== null ? ' · ' + String(v) : '')
    return (
      <span data-field={key} title={hint} className={watchTone(key, v)}>
        {label}
      </span>
    )
  }
  const symbol = (s: string) => (
    <button type="button" className="ws-link" title={companyOf(s)} onClick={() => props.onSelect(s)}>
      {s}
    </button>
  )
  const actions = (s: string) => (
    <span className="qv-actions">
      <button type="button" title={'Open ' + s + ' chart'} onClick={() => props.onOpen(s, 'Charts')}>
        Chart
      </button>
      <button
        type="button"
        title={'Open ' + s + ' option chain'}
        onClick={() => props.onOpen(s, 'Options')}
      >
        Chain
      </button>
    </span>
  )
  const cardFields: Exclude<QuoteSort, 'symbol'>[] =
    view === 'Heatmap' ? ['last', 'change'] : view === 'Compact' ? columns.slice(0, 2) : columns.slice()
  if (customQuote) cardFields.unshift('custom')
  const apply = (next: WatchField[]) => {
    const visible = sort === 'symbol' || sort === 'custom' || next.includes(sort)
    save({ ...layout, columns: next, sort: visible ? sort : next[0], ascending: visible && ascending })
    edit(false)
  }
  return (
    <section aria-label="Quotes" className="ws-market qv">
      <div className="ws-compact">
        <Scope scope={scope} lists={props.lists} universe={props.universe} onScope={change} />
        <input
          type="search"
          aria-label="Filter displayed symbols"
          placeholder="Filter symbols"
          maxLength={60}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Quote view"
          value={view}
          onChange={(e) => {
            const v = quoteViews.find((item) => item === e.target.value)
            if (v) save({ ...layout, view: v })
          }}
        >
          {quoteViews.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <button type="button" onClick={() => edit(true)}>
          Columns
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => openIndustry(true)}>
          Industries
        </button>
        {classify && (
          <IndustryDialog
            source={source}
            symbols={industrySymbols(props, scope, needle)}
            close={() => openIndustry(false)}
            lists={props.lists}
            onSaveList={props.onSaveList}
          >
            <label className="ind-check">
              <input
                type="checkbox"
                checked={displayLabels}
                onChange={(e) => showLabels(e.target.checked)}
              />
              Show sector and industry in Table view
            </label>
          </IndustryDialog>
        )}
        <QuoteExport
          feed={props}
          symbols={shown.map(({ r }) => r.symbol)}
          columns={columns}
          custom={exported}
          omitLabels={customQuote?.textOutput}
        />
        {onOpenFormula && (
          <button
            type="button"
            disabled={!shown.length}
            onClick={() => onOpenFormula(shown.map(({ r }) => r.symbol))}
          >
            Custom quote
          </button>
        )}
        {view !== 'Table' && (
          <span className="qv-sort">
            <select
              aria-label="Sort quotes by"
              value={sort}
              onChange={(e) => {
                const key = keys.find((k) => k === e.target.value)
                if (key) order(key)
              }}
            >
              {keys.map((k) => (
                <option key={k} value={k} title={title(k)}>
                  {head(k)}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label={ascending ? 'Sort descending' : 'Sort ascending'}
              onClick={() => order(sort)}
            >
              {ascending ? '▲' : '▼'}
            </button>
          </span>
        )}
        <Snapshot {...props} covered={rows.length} total={total} failed={failed} />
      </div>
      <div className="ws-table-wrap">
        {!shown.length ? (
          <p className="ws-progress">
            {props.loading ? 'Loading prices…' : 'No priced symbols match this selection.'}
          </p>
        ) : view === 'Table' ? (
          <table className="ws-data" aria-label="MarketWatch quotes">
            <thead>
              <tr>
                {keys.map((key) => (
                  <th
                    key={key}
                    aria-sort={sort === key ? (ascending ? 'ascending' : 'descending') : 'none'}
                  >
                    <button type="button" title={title(key)} onClick={() => order(key)}>
                      {head(key)} {sort === key ? (ascending ? '▲' : '▼') : ''}
                    </button>
                  </th>
                ))}
                {displayLabels && (
                  <>
                    <th>Sector</th>
                    <th>Industry</th>
                  </>
                )}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={item.r.symbol} data-active={item.r.symbol === props.selected}>
                  {keys.map((key) => (
                    <td key={key} style={key === 'custom' ? item.custom?.style : undefined}>
                      {key === 'symbol' ? symbol(item.r.symbol) : cell(item, key)}
                    </td>
                  ))}
                  {displayLabels && (
                    <>
                      <td>{industries.get(item.r.symbol)?.sector || '—'}</td>
                      <td>{industries.get(item.r.symbol)?.industry || '—'}</td>
                    </>
                  )}
                  <td>{actions(item.r.symbol)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div
            className="qv-grid"
            data-mode={view}
            role="list"
            aria-label={'Quote ' + view.toLowerCase()}
          >
            {shown.map((item) => {
              const { symbol: s, pct } = item.r
              return (
                <div
                  className="qv-card"
                  role="listitem"
                  key={s}
                  data-active={s === props.selected}
                  data-symbol={s}
                  style={view === 'Heatmap' ? { background: tileColor(pct) } : undefined}
                >
                  <div className="qv-id">
                    {symbol(s)}
                    {view === 'Cards' && <small>{companyOf(s)}</small>}
                  </div>
                  <dl>
                    {cardFields.map((key) => (
                      <div key={key}>
                        <dt title={title(key)}>{head(key)}</dt>
                        <dd>{cell(item, key)}</dd>
                      </div>
                    ))}
                  </dl>
                  {actions(s)}
                </div>
              )
            })}
          </div>
        )}
      </div>
      <div className="ws-legend">
        {view === 'Heatmap' ? 'Color by day move · ' : ''}Times in ET · {shown.length} rows ·{' '}
        {shown.filter(({ r }) => indices.has(r.symbol)).length} indices · {total - rows.length} unpriced
      </div>
      {editing && (
        <QuoteColumns
          source={source}
          initial={columns}
          closed={closed}
          apply={apply}
          close={() => edit(false)}
        />
      )}
    </section>
  )
}
