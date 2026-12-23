import { marketName } from '../../shared/model.ts'
import { lazy, Suspense, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { OptionContract, Source } from '../../shared/model.ts'
import type { Direction, Leg, Right } from './payoff.ts'
import { MAX_LEGS, MAX_QUANTITY, positive, quotedPrice, sameSeries, type SeriesRow } from './chain.ts'
import { Dialog } from '../components/Core.tsx'
import {
  channelNumbers,
  color,
  columnNumber,
  isSendColumn,
  receives,
  target,
  type Channel,
  type Targets,
} from './contractLinks.ts'
import { dash, price, strikeText, timestamp } from './display.ts'
import {
  columnLabels,
  metricKeys,
  columnsFor,
  isCustom,
  metricText,
  type Column,
  type Settings,
} from './chainLayout.ts'

const StrikeHistory = lazy(async () => ({
  default: (await import('../desktop/OptionHistory.tsx')).StrikeHistory,
}))

interface Props {
  source?: Source
  rows: SeriesRow[]
  atm: number | null
  spot: number | null
  settings: Settings
  width: number
  legs: Leg[]
  onSelect: (contract: OptionContract, side: Direction) => void
  onSend: (n: Channel, contract: OptionContract) => void
  targets: Targets
  centerRequest: number
  disabled: boolean
  compact: boolean
  heightKey: number
  asOf: number
}

function depthWidth(n: number | null, highest: number) {
  return positive(n) && highest > 0 ? Math.min(100, (n / highest) * 100) : 0
}

export function moveFocus(e: KeyboardEvent<HTMLTableElement>) {
  const Button = e.currentTarget.ownerDocument.defaultView?.HTMLButtonElement
  if (
    !Button ||
    !(e.target instanceof Button) ||
    !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)
  )
    return
  e.preventDefault()
  e.stopPropagation()
  const cell = e.target.closest<HTMLTableCellElement>('td,th')
  const row = cell?.parentElement
  if (!cell || !row) return
  const down = e.key === 'ArrowDown' || e.key === 'ArrowRight'
  const vertical = e.key === 'ArrowDown' || e.key === 'ArrowUp'
  let node: Element | null = vertical ? row : cell
  while (node) {
    node = down ? node.nextElementSibling : node.previousElementSibling
    if (!node) return
    const target = vertical ? node.children.item(cell.cellIndex) : node
    if (!vertical && target?.tagName === 'TH') continue
    const btn = target?.querySelector('button:enabled')
    if (btn instanceof Button) {
      btn.focus({ preventScroll: true })
      const host = btn.closest('.op-table-wrap')
      if (host) {
        const rect = btn.getBoundingClientRect()
        const bounds = host.getBoundingClientRect()
        if (rect.left < bounds.left || rect.right > bounds.left + host.clientWidth) {
          host.scrollLeft += rect.left - bounds.left - (host.clientWidth - rect.width) / 2
        }
        const relative = rect.top - bounds.top
        if (relative < 60 || relative > host.clientHeight - 31)
          host.scrollTop += relative - host.clientHeight / 2
      }
      return
    }
  }
}

export function OptionTable({
  source,
  rows,
  atm,
  spot,
  settings,
  width,
  legs,
  onSelect,
  onSend,
  targets,
  centerRequest,
  disabled,
  compact,
  heightKey,
  asOf,
}: Props) {
  const [inspect, setInspect] = useState<SeriesRow | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const latest = useRef<HTMLTableRowElement>(null)
  const hasRows = rows.length > 0
  const hasATM = atm !== null
  // Returning from the phone payoff should put the staged contract back in view.
  const userStrike = useRef<number | null>(compact ? (legs.at(-1)?.strike ?? null) : null)
  const countKey = rows.length
  // A phone can first paint the desktop rows before ResizeObserver measures
  // the workspace. Recenter when the taller touch rows replace them.
  useLayoutEffect(() => {
    const host = scroller.current
    if (!host || !hasRows) return
    const active = userStrike.current
    userStrike.current = null
    const target =
      active === null
        ? null
        : host.querySelector<HTMLTableRowElement>('tr[data-strike="' + active + '"]')
    const row = target ?? latest.current
    if (row) {
      const headerHeight = host.querySelector('thead')?.offsetHeight ?? 48
      const rowHeight = row.offsetHeight || 1
      const centered =
        host.scrollTop +
        row.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        (host.clientHeight + headerHeight - rowHeight) / 2
      host.scrollTop = Math.round(centered / rowHeight) * rowHeight
    }
  }, [centerRequest, hasRows, hasATM, countKey, heightKey, compact])
  const { view } = settings
  const columns = columnsFor(settings, width)
  const links = columns.filter(isSendColumn).length
  const columnWidth = links ? (columns.length - links) * 68 + links * 42 : columns.length * 76
  const scrollable = isCustom(view)
  useLayoutEffect(() => {
    const host = scroller.current
    if (host && scrollable) host.scrollLeft = (host.scrollWidth - host.clientWidth) / 2
  }, [width, scrollable, settings, centerRequest])

  const putColumns = [...columns].reverse()
  const selected = new Map(legs.map((l) => [l.symbol, l]))
  const blocked = (c: OptionContract, side: Direction) => {
    const leg = selected.get(c.symbol)
    const at = side === 'buy' ? c.askTime : c.bidTime
    return (
      disabled ||
      quotedPrice(c, side) === null ||
      (positive(at) && at > asOf + 5) ||
      (!leg && legs.length >= MAX_LEGS) ||
      (!!leg && (!sameSeries(leg, c) || (leg.side === side && leg.quantity >= MAX_QUANTITY)))
    )
  }
  const choose = (c: OptionContract, side: Direction) => {
    if (blocked(c, side)) return
    userStrike.current = !compact && legs.length === 0 ? c.strike : null
    onSelect(c, side)
    setInspect(null)
  }
  const maxVolume = Math.max(0, ...rows.flatMap((r) => [r.call?.volume ?? 0, r.put?.volume ?? 0]))
  const maxInterest = Math.max(
    0,
    ...rows.flatMap((r) => [r.call?.openInterest ?? 0, r.put?.openInterest ?? 0]),
  )
  const header = (cols: Column[], type: Right) =>
    cols.map((col) => (
      <th
        key={type + col}
        scope="col"
        title={columnLabels[col][1]}
        className={isSendColumn(col) ? 'oc-send-head' : 'op-numeric op-col-' + col}
        aria-label={isSendColumn(col) ? columnLabels[col][1] : undefined}
      >
        {isSendColumn(col) ? '↗ ' + columnNumber(col) : columnLabels[col][0]}
      </th>
    ))
  const side = (r: SeriesRow, type: Right, cols: Column[]) => {
    const c = r[type]
    const maySend = !!links && !disabled && !!c && !!target(c)
    const itm = positive(spot) && (type === 'call' ? r.strike < spot : r.strike > spot)
    const leg = c ? selected.get(c.symbol) : undefined
    const common = (itm ? ' op-itm' : '') + (leg ? ' op-pick' : '')
    return cols.map((col) => {
      const k = type + col
      if (!c)
        return (
          <td key={k} className="op-absent">
            {dash}
          </td>
        )
      if (isSendColumn(col)) {
        const n = columnNumber(col)
        return (
          <td key={k} className={'oc-destination' + common}>
            <button
              type="button"
              style={{ color: color(n) }}
              title={c.symbol + ' → Option link ' + n}
              aria-label={'Send ' + strikeText(c.strike) + ' ' + type + ' to ' + n}
              aria-pressed={receives(targets[n], c)}
              disabled={!maySend}
              onClick={() => onSend(n, c)}
            >
              {n}
            </button>
          </td>
        )
      }
      if (col !== 'bid' && col !== 'ask') {
        const value = metricText(c, col, spot)
        const description = col === 'volume' || col === 'openInterest' ? (c[col] ?? dash) : value
        const depth =
          view !== 'Activity' && view !== 'Liquidity' && !scrollable
            ? 0
            : col === 'volume'
              ? depthWidth(c.volume, maxVolume)
              : col === 'openInterest'
                ? depthWidth(c.openInterest, maxInterest)
                : 0
        return (
          <td
            key={k}
            className={'op-data op-col-' + col + common}
            title={c.symbol + ' · ' + columnLabels[col][1] + ' · ' + description}
          >
            {depth > 0 && <i className={'op-bar op-' + type} style={{ width: depth + '%' }} />}
            <span>{value}</span>
          </td>
        )
      }
      const direction = col === 'bid' ? 'sell' : 'buy'
      const changed = leg && !sameSeries(leg, c)
      const chosen = !changed && leg?.side === direction
      const time = col === 'bid' ? c.bidTime : c.askTime
      const action =
        (direction === 'buy' ? 'Buy ' : 'Sell ') + strikeText(c.strike) + ' ' + type + ' at ' + col
      const desc = action + ' ' + price(c[col]) + ' · ' + c.symbol + ' · ' + timestamp(time)
      const crossed = positive(c.bid) && positive(c.ask) && c.bid > c.ask
      const old = positive(time) && asOf - time > 900
      return (
        <td key={k} className={'op-price-cell op-col-' + col + common}>
          <button
            className={'op-quote ' + (chosen ? 'op-selected ' : '') + (old ? 'op-old' : '')}
            disabled={blocked(c, direction)}
            data-option-symbol={c.symbol}
            aria-label={action}
            aria-pressed={chosen}
            title={
              changed
                ? 'Contract terms changed. Remove the staged leg before selecting this series.'
                : crossed
                  ? 'Crossed market. Entry disabled.'
                  : desc +
                    (old ? ' · More than 15 min old' : '') +
                    (chosen ? ' · Add one at the staged price' : leg ? ' · Flip side' : '')
            }
            onClick={() => choose(c, direction)}
          >
            {chosen && <span className="op-qty-dot" />}
            {price(c[col])}
          </button>
        </td>
      )
    })
  }
  return (
    <div className="op-table-wrap" ref={scroller}>
      <table
        className={'op-chain-table' + (scrollable ? ' oc-custom' : '')}
        style={scrollable ? { minWidth: 84 + columnWidth * 2 } : undefined}
        aria-label="Options chain"
        onKeyDown={moveFocus}
      >
        <colgroup>
          {columns.map((c) => (
            <col key={c} className={isSendColumn(c) ? 'oc-link-col' : 'oc-width-' + c} />
          ))}
          <col className="op-strike-col" />
          {putColumns.map((c) => (
            <col key={c} className={isSendColumn(c) ? 'oc-link-col' : 'oc-width-' + c} />
          ))}
        </colgroup>
        <thead>
          <tr className="op-groups">
            <th colSpan={columns.length} scope="colgroup">
              <span>Calls</span>
            </th>
            <th
              className="op-strike-cell"
              scope="col"
              rowSpan={2}
              title="Select a strike to compare all call and put details"
            >
              Strike
            </th>
            <th colSpan={columns.length} scope="colgroup">
              <span>Puts</span>
            </th>
          </tr>
          <tr>
            {header(columns, 'call')}
            {header(putColumns, 'put')}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, index) => {
            const near = atm !== null && r.strike === atm
            return (
              <tr
                key={r.strike}
                ref={
                  near || (atm === null && index === Math.floor(rows.length / 2)) ? latest : undefined
                }
                className={near ? 'op-atm' : ''}
                data-strike={r.strike}
              >
                {side(r, 'call', columns)}
                <th
                  scope="row"
                  className="op-strike-cell"
                  title={near ? 'Nearest strike to ' + price(spot) : undefined}
                >
                  {near && <i />}
                  <button
                    className="oc-inspect"
                    aria-label={'Inspect strike ' + strikeText(r.strike)}
                    title="Compare call and put details"
                    onClick={() => setInspect(r)}
                  >
                    {strikeText(r.strike)}
                  </button>
                </th>
                {side(r, 'put', putColumns)}
              </tr>
            )
          })}
        </tbody>
      </table>
      {inspect && (
        <StrikeDetails
          source={source}
          expected={inspect}
          latest={rows.find((r) => r.strike === inspect.strike)}
          spot={spot}
          asOf={asOf}
          blocked={blocked}
          choose={choose}
          send={(n, c) => {
            onSend(n, c)
            setInspect(null)
          }}
          disabled={disabled}
          close={() => setInspect(null)}
        />
      )}
    </div>
  )
}
function StrikeDetails({
  source,
  expected,
  latest,
  spot,
  asOf,
  blocked,
  choose,
  send,
  disabled,
  close,
}: {
  source?: Source
  expected: SeriesRow
  latest?: SeriesRow
  spot: number | null
  asOf: number
  blocked: (c: OptionContract, side: Direction) => boolean
  choose: (c: OptionContract, side: Direction) => void
  send: (n: Channel, c: OptionContract) => void
  disabled: boolean
  close: () => void
}) {
  const [channel, setChannel] = useState<Channel>(1)
  const [chart, showChart] = useState<OptionContract | null>(null)
  const returnTo = useRef<Right | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const inspect = useRef<Partial<Record<Right, HTMLButtonElement | null>>>({})
  useLayoutEffect(() => {
    if (chart) {
      returnTo.current = chart.type
      back.current?.focus()
    } else if (returnTo.current) {
      inspect.current[returnTo.current]?.focus()
      returnTo.current = null
    }
  }, [chart])
  const base = expected.call ?? expected.put!
  const matching = (type: Right) => {
    const item = latest?.[type]
    const original = expected[type]
    return item &&
      original &&
      item.symbol === original.symbol &&
      item.expiration === original.expiration &&
      item.underlying === original.underlying &&
      item.multiplier === original.multiplier &&
      item.type === type &&
      item.strike === expected.strike
      ? item
      : null
  }
  const pair = [matching('call'), matching('put')]
  if (chart && source)
    return (
      <Dialog
        title={base.underlying + ' · ' + strikeText(expected.strike) + ' ' + chart.type + ' chart'}
        close={close}
        wide
      >
        <div className="oh-root oc-history">
          <header>
            <span>
              {source === 'demo'
                ? 'Simulated contract history'
                : marketName(source) + ' · Sampled history'}
            </span>
            <button ref={back} type="button" onClick={() => showChart(null)}>
              Back to strike
            </button>
          </header>
          <Suspense
            fallback={
              <p className="oh-note" role="status">
                Opening contract chart…
              </p>
            }
          >
            <StrikeHistory option={chart} source={source} />
          </Suspense>
        </div>
      </Dialog>
    )
  return (
    <Dialog title={base.underlying + ' · ' + strikeText(expected.strike) + ' strike'} close={close} wide>
      <div className="oc-dialog">
        <div className="oc-summary">
          <strong>{base.expiration}</strong>
          <span>Simulation only · Spot {price(spot)}</span>
        </div>
        <div className="oc-contracts">
          {pair.map((c, i) =>
            c ? (
              <div key={c.symbol}>
                <strong>
                  {i ? 'Put' : 'Call'} ·{' '}
                  {positive(c.multiplier) ? c.multiplier + '×' : 'Multiplier unknown'}
                </strong>
                <span>{c.symbol}</span>
                {(['bid', 'ask'] as const).map((field) => {
                  const side = field === 'ask' ? 'buy' : 'sell'
                  const time = field === 'ask' ? c.askTime : c.bidTime
                  const old = positive(time) && asOf - time > 900
                  return (
                    <div key={field}>
                      <button
                        className={side === 'buy' ? 'oc-buy' : 'oc-sell'}
                        disabled={blocked(c, side)}
                        aria-label={'Simulate ' + side + ' ' + c.type + ' at ' + field}
                        onClick={() => choose(c, side)}
                      >
                        {side === 'buy' ? 'Buy' : 'Sell'} · {price(c[field])}
                      </button>
                      <small className={old ? 'oc-caution' : ''}>
                        {timestamp(time)}
                        {old ? ' · Over 15 min old' : ''}
                      </small>
                    </div>
                  )
                })}
                <small>Last · {timestamp(c.lastTime)}</small>
                {source && (
                  <button
                    type="button"
                    ref={(node) => {
                      inspect.current[c.type] = node
                    }}
                    disabled={disabled || !target(c)}
                    onClick={() => showChart(c)}
                  >
                    Chart {c.type}
                  </button>
                )}
              </div>
            ) : (
              <p key={i}>{i ? 'Put' : 'Call'} unavailable</p>
            ),
          )}
        </div>
        <div className="oc-send-tools">
          <label>
            Send to
            <select
              aria-label="Option link destination"
              value={channel}
              onChange={(e) => setChannel(Number(e.target.value) as Channel)}
            >
              {channelNumbers.map((n) => (
                <option key={n} value={n}>
                  Link {n}
                </option>
              ))}
            </select>
          </label>
          {pair.map(
            (c, i) =>
              c && (
                <button
                  type="button"
                  key={c.symbol}
                  disabled={disabled || !target(c)}
                  onClick={() => send(channel, c)}
                >
                  Send {i ? 'put' : 'call'}
                </button>
              ),
          )}
        </div>
        <table className="oc-details" aria-label="Strike comparison">
          <thead>
            <tr>
              <th scope="col">Call</th>
              <th scope="col">Metric</th>
              <th scope="col">Put</th>
            </tr>
          </thead>
          <tbody>
            {metricKeys.map((key) => {
              const values = pair.map((c) => (c ? metricText(c, key, spot) : dash))
              return (
                <tr key={key}>
                  <td>{values[0]}</td>
                  <th scope="row">{columnLabels[key][1]}</th>
                  <td>{values[1]}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p>
          Bid simulates a sale. Ask simulates a purchase. Selecting the same side adds one at your staged
          price. The opposite side flips the leg.
        </p>
      </div>
    </Dialog>
  )
}
