import { memo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { Print, Tape, Venue } from '../../shared/stream.ts'
import { Dialog, IconButton, Item, Menu } from '../components/Core.tsx'
import { time } from '../lib/format.ts'
import { depthFault, type Location } from '../tools/tapeEvents.ts'
import {
  tapeLabels,
  defaults,
  fields,
  readTapeFields,
  matches,
  sortVenues,
  spread,
  rankedBook,
  levelColumns,
  filterTrades,
  noFilter,
  type Filters,
  type Cell,
  type RankedLevel,
  type Side,
  type View,
  type VenueSort,
} from './tapeModel.ts'

const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
const quote = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
const number = (n?: number | null) => (n == null ? '—' : fmt.format(n))
const px = (n?: number | null) => (n == null ? '—' : quote.format(n))
const stamp = (t: number) => time(t / 1000) + '.' + String(t % 1000).padStart(3, '0')

export function TapeColumns({
  view,
  cols,
  save,
  close,
}: {
  view: View
  cols: Cell[]
  save: (cols: Cell[]) => void
  close: () => void
}) {
  const [draft, set] = useState(cols)
  const move = (i: number, d: number) => {
    const next = draft.slice()
    next.splice(i + d, 0, ...next.splice(i, 1))
    set(next)
  }
  return (
    <Dialog title={tapeLabels[view] + ' columns'} close={close}>
      <div className="modal-body tg-columns">
        {[...draft, ...fields[view].filter((c) => !draft.includes(c))].map((c, i) => {
          const selected = i < draft.length
          const less = draft.filter((f) => f !== c)
          return (
            <div key={c}>
              <label>
                <input
                  type="checkbox"
                  disabled={selected && readTapeFields(view, less).includes(c)}
                  checked={selected}
                  onChange={() => set(selected ? less : [...draft, c])}
                />
                {c}
              </label>
              {selected && (
                <>
                  <IconButton label={'Move ' + c + ' up'} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={14} />
                  </IconButton>
                  <IconButton
                    label={'Move ' + c + ' down'}
                    disabled={i === draft.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown size={14} />
                  </IconButton>
                </>
              )}
            </div>
          )
        })}
        {view === 'prices' && (
          <p>
            Venue identifiers appear only in the venue book. Bid and ask totals accumulate displayed size
            from the best price down each side.
          </p>
        )}
        <footer>
          <button type="button" onClick={() => set(defaults(view))}>
            Defaults
          </button>
          <button
            type="button"
            onClick={() => {
              save(draft)
              close()
            }}
          >
            Apply columns
          </button>
        </footer>
      </div>
    </Dialog>
  )
}
export type TableOptions = {
  editing: boolean
  filter: Filters
  byVenue: boolean
  side: Side
  venue: string
  limit: number
  sort: VenueSort
  desc: boolean
}
export function initialTable(view: View): TableOptions {
  return {
    editing: false,
    filter: noFilter,
    byVenue: view === 'depth',
    side: 'Both',
    venue: '',
    limit: 10,
    sort: 'Bid',
    desc: true,
  }
}
export type TableProps = {
  tape: Tape
  now: number
  locations: WeakMap<Print, Location>
  cols: Cell[]
  setup: () => void
  options: TableOptions
  changeOptions: (patch: Partial<TableOptions>) => void
}
function venueList(values: string[], picked: string, choose: (s: string) => void, label: string) {
  const choices = Array.from(new Set(picked ? [...values, picked] : values)).sort()
  return (
    <select value={picked} onChange={(e) => choose(e.target.value)} aria-label={label}>
      <option value="">All venues</option>
      {choices.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  )
}
function Table({
  view,
  cols,
  children,
  setup,
  order,
  sizeMenu,
}: {
  view: View
  cols: Cell[]
  children: ReactNode
  setup: () => void
  order?: { field: VenueSort; down: boolean; choose: (col: VenueSort) => void }
  sizeMenu?: ReactNode
}) {
  return (
    <div className="tg-scroll" tabIndex={0} role="region" aria-label={tapeLabels[view] + ' rows'}>
      <table aria-label={tapeLabels[view] + ' table'}>
        <thead
          onContextMenu={(e) => {
            e.preventDefault()
            setup()
          }}
        >
          <tr>
            {cols.map((c) => (
              <th
                key={c}
                scope="col"
                aria-sort={order?.field === c ? (order.down ? 'descending' : 'ascending') : undefined}
              >
                {order ? (
                  <button type="button" onClick={() => order.choose(c as VenueSort)}>
                    {c}
                    {order.field === c ? (order.down ? ' ↓' : ' ↑') : ''}
                  </button>
                ) : c === 'Size' && sizeMenu ? (
                  sizeMenu
                ) : (
                  c
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
function tickLabel(p: Print) {
  return p.tick === 'up' ? '↑' : p.tick === 'down' ? '↓' : p.tick === 'unchanged' ? '=' : '—'
}
function printCell(field: Cell, p: Print, location: Location, showTick: boolean) {
  if (field === 'Time ET') return stamp(p.time)
  if (field === 'Size') return number(p.size)
  if (field === 'Price')
    return (
      <span className={p.tick === 'up' ? 'positive' : p.tick === 'down' ? 'negative' : ''}>
        {showTick && p.tick ? tickLabel(p) + ' ' : ''}
        {px(p.price)}
      </span>
    )
  if (field === 'Tick') return tickLabel(p)
  if (field === 'Venue') return p.exchange
  if (field === 'Sequence') return p.sequence
  return location
}
const SaleRow = memo(function SaleRow({
  p,
  cols,
  location,
}: {
  p: Print
  cols: Cell[]
  location: Location
}) {
  return (
    <tr title={'Trade ' + p.sequence + ' · ' + location}>
      {cols.map((c) => (
        <td key={c}>{printCell(c, p, location, !cols.includes('Tick'))}</td>
      ))}
    </tr>
  )
})

export function SalesTable({ tape, locations, now, cols, setup, options, changeOptions }: TableProps) {
  const { filter, editing } = options
  const changed = (Object.keys(noFilter) as (keyof Filters)[]).some(
    (key) => filter[key] !== noFilter[key],
  )
  const change = (p: Partial<Filters>) => changeOptions({ filter: { ...filter, ...p } })
  const { rows, recent, invalid } = filterTrades(tape.prints, locations, filter, now)
  const sizeMenu = (
    <Menu label="Filter by trade size" button="Size ▾" width={194}>
      {(close) => (
        <>
          {['', '100', '500', '1000', '10000'].map((min) => (
            <Item
              key={min}
              current={filter.min === min && !filter.max}
              onClick={() => {
                change({ min, max: '' })
                close()
              }}
            >
              {min ? number(Number(min)) + ' or more' : 'All sizes'}
            </Item>
          ))}
          <Item
            onClick={() => {
              changeOptions({ editing: true })
              close()
            }}
          >
            Custom size range…
          </Item>
        </>
      )}
    </Menu>
  )
  return (
    <>
      <div className="tg-line">
        <button
          type="button"
          aria-expanded={editing}
          onClick={() => changeOptions({ editing: !editing })}
        >
          Filters{changed ? ' •' : ''}
        </button>
        <span>
          {rows.length}/{recent} · 30s
        </span>
        {changed && (
          <button type="button" onClick={() => changeOptions({ filter: noFilter })}>
            Clear
          </button>
        )}
      </div>
      {editing && (
        <div className="tg-filter">
          <label>
            Min size
            <input
              aria-label="Minimum sidebar size"
              value={filter.min}
              maxLength={25}
              placeholder="0"
              inputMode="decimal"
              onChange={(e) => change({ min: e.target.value })}
            />
          </label>
          <label>
            Max size
            <input
              aria-label="Maximum sidebar size"
              value={filter.max}
              maxLength={25}
              placeholder="Any"
              inputMode="decimal"
              onChange={(e) => change({ max: e.target.value })}
            />
          </label>
          <select
            aria-label="Print vs quote"
            value={filter.match}
            onChange={(e) => change({ match: e.target.value as Filters['match'] })}
          >
            <option value="All">Any quote</option>
            {matches.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Tick direction"
            value={filter.tick}
            onChange={(e) => change({ tick: e.target.value })}
          >
            <option value="">All ticks</option>
            <option value="up">Uptick</option>
            <option value="down">Downtick</option>
            <option value="unchanged">Unchanged</option>
            <option value="unknown">Unknown</option>
          </select>
          {venueList(
            tape.prints.map((p) => p.exchange),
            filter.venue,
            (venue) => change({ venue }),
            'Trade venue',
          )}
        </div>
      )}
      {invalid ? (
        <p role="alert">
          Use a nonnegative minimum and a positive maximum at least as large, with up to eight decimals.
        </p>
      ) : null}
      {rows.length ? (
        <Table view="sales" cols={cols} setup={setup} sizeMenu={sizeMenu}>
          {rows.map((p) => (
            <SaleRow key={p.sequence} p={p} cols={cols} location={locations.get(p) ?? 'Unknown'} />
          ))}
        </Table>
      ) : !invalid ? (
        <p>
          {recent
            ? 'No matching prints.'
            : tape.prints.length
              ? 'No fresh prints in the last 30 seconds.'
              : 'Waiting for reported trades.'}
        </p>
      ) : null}
      <small>
        Last 250 received · Arrows show tick direction. A quote match estimates location, never who
        initiated the trade.
      </small>
    </>
  )
}

function venueCell(c: Cell, v: Venue) {
  if (c === 'Venue') return v.exchange
  if (c === 'Bid') return px(v.bid)
  if (c === 'Bid sz') return number(v.bid === null ? null : v.bidSize)
  if (c === 'Ask') return px(v.ask)
  if (c === 'Ask sz') return number(v.ask === null ? null : v.askSize)
  const value = spread(v)
  return value !== null && value < 0 ? 'Crossed' : px(value)
}
function levelCell(c: Cell, l: RankedLevel | undefined) {
  if (!l) return '—'
  if (c.endsWith('venue')) return l.exchange ?? '—'
  if (c.endsWith('total')) return number(l.total)
  if (c.endsWith('sz')) return number(l.size)
  return px(l.price)
}
function shade(c: Cell) {
  return c.startsWith('Bid') ? 'tg-bid' : c.startsWith('Ask') ? 'tg-ask' : ''
}
export function BookTable({
  tape,
  now,
  cols,
  setup,
  view,
  options,
  changeOptions,
}: TableProps & { view: 'depth' | 'prices' }) {
  const venueOnly = view === 'depth'
  const { byVenue, side, venue, limit, editing: filters } = options
  const sort = cols.includes(options.sort) ? options.sort : 'Venue'
  const desc = sort === options.sort && options.desc
  const data = byVenue ? tape.venues : tape.book
  const fault = depthFault(data, now)
  const ranked = rankedBook(tape, byVenue, limit, venue)
  const topBid = ranked.bids[0]?.price,
    topAsk = ranked.asks[0]?.price
  const crossed = topBid !== undefined && topAsk !== undefined && topBid > topAsk
  const rows = sortVenues(tape.venues?.venues ?? [], sort, desc, venue)
  const count = Math.max(
    side === 'Asks' ? 0 : ranked.bids.length,
    side === 'Bids' ? 0 : ranked.asks.length,
  )
  const columns = levelColumns(cols, byVenue, side)
  const order = {
    field: sort,
    down: desc,
    choose: (col: VenueSort) => {
      changeOptions({ sort: col, desc: col === sort ? !desc : col === 'Bid' || col.endsWith('sz') })
    },
  }
  return (
    <>
      <div className="tg-line">
        {!venueOnly && (
          <select
            value={byVenue ? 'venue' : 'price'}
            onChange={(e) => changeOptions({ byVenue: e.target.value === 'venue' })}
            aria-label="Sidebar book"
          >
            <option value="price">By price</option>
            <option value="venue">By venue</option>
          </select>
        )}
        {venueOnly && <span>Best per venue</span>}
        <button
          type="button"
          aria-expanded={filters}
          onClick={() => changeOptions({ editing: !filters })}
        >
          Filters{(byVenue && venue) || (!venueOnly && (side !== 'Both' || limit !== 10)) ? ' •' : ''}
        </button>
      </div>
      {filters && (
        <div className="tg-filter">
          {!venueOnly && (
            <>
              <select
                aria-label="Visible book sides"
                value={side}
                onChange={(e) => changeOptions({ side: e.target.value as Side })}
              >
                <option>Both</option>
                <option>Bids</option>
                <option>Asks</option>
              </select>
              <select
                aria-label="Sidebar levels per side"
                value={limit}
                onChange={(e) => changeOptions({ limit: Number(e.target.value) })}
              >
                {[5, 10, 20].map((l) => (
                  <option key={l} value={l}>
                    {l} levels
                  </option>
                ))}
              </select>
            </>
          )}
          {byVenue &&
            venueList(
              tape.venues?.venues?.map((row) => row.exchange) ?? [],
              venue,
              (venue) => changeOptions({ venue }),
              venueOnly ? 'Depth venue' : 'Level II venue',
            )}
        </div>
      )}
      {fault || !data ? (
        <p>
          {fault === 'stale'
            ? 'Last depth is over 30 seconds old.'
            : fault === 'future'
              ? 'Depth time is ahead of the local clock.'
              : byVenue
                ? tape.book
                  ? 'Only price levels have arrived. No venue quotes.'
                  : 'Waiting for venue quotes.'
                : tape.venues
                  ? 'Only venue quotes have arrived. Choose By venue.'
                  : 'Waiting for price levels.'}
        </p>
      ) : (
        <>
          <div className="tg-foot">
            <small>
              {stamp(data.time ?? data.at)} ET{data.time === null ? ' · packet' : ''}
            </small>
            {crossed ? (
              <span>Crossed</span>
            ) : topBid === undefined || topAsk === undefined ? (
              <span>Incomplete</span>
            ) : (
              <span>Δ {px(topAsk - topBid)}</span>
            )}
          </div>
          {venueOnly ? (
            rows.length ? (
              <Table view={view} cols={cols} setup={setup} order={order}>
                {rows.map((v, i) => (
                  <tr key={v.exchange + i}>
                    {cols.map((c) => (
                      <td
                        key={c}
                        className={shade(c)}
                        data-best={
                          (c === 'Bid' && v.bid === topBid) ||
                          (c === 'Ask' && v.ask === topAsk) ||
                          undefined
                        }
                      >
                        {venueCell(c, v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </Table>
            ) : (
              <p>{venue ? 'No current quote at ' + venue + '.' : 'No displayed venue quotes.'}</p>
            )
          ) : count ? (
            <Table view={view} cols={columns} setup={setup}>
              {Array.from({ length: count }, (_, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td
                      key={c}
                      className={shade(c)}
                      data-best={(!i && ['Bid', 'Ask'].includes(c)) || undefined}
                    >
                      {levelCell(c, c.startsWith('Bid') ? ranked.bids[i] : ranked.asks[i])}
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
          ) : (
            <p>No size for this selection.</p>
          )}
          <small>
            {byVenue ? 'Reported venues only.' : 'Displayed size per price.'} Feed units · coverage can
            vary.
          </small>
        </>
      )}
    </>
  )
}
