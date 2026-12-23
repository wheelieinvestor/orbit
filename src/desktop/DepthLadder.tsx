import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { delta, imbalance, profileAt, sizeOf, type Flow, type PriceFlow } from './depthFlow.ts'
import { totals } from './depthModel.ts'
import { amount, label, quote, stamp } from './depthPaint.ts'
import { tone } from '../lib/format.ts'

export interface LadderOptions {
  columns: { volume: boolean; trades: boolean; changes: boolean; net: boolean }
  running: boolean
  halfLife: number
}
export const signedAmount = (n: number) => (n > 0 ? '+' : '') + label(n)
export const pct = (n: number) => (n > 0 ? '+' : '') + (n * 100).toFixed(1) + '%'

function VolumeCell({ data, peak }: { data: PriceFlow; peak: number }) {
  const value = sizeOf(data.volume)
  return (
    <td className="dm-activity" title={'Volume ' + amount(value)}>
      {value > 0 && <i style={{ width: (100 * value) / peak + '%' }} />}
      <span>{label(value)}</span>
    </td>
  )
}

const pageSize = 60
function Pages({
  pages,
  current,
  setPage,
}: {
  pages: number
  current: number
  setPage: (page: number) => void
}) {
  return pages > 1 ? (
    <>
      <button disabled={!current} onClick={() => setPage(current - 1)}>
        Prev
      </button>
      <span>
        {current + 1} / {pages}
      </span>
      <button disabled={current === pages - 1} onClick={() => setPage(current + 1)}>
        Next
      </button>
    </>
  ) : null
}

function TimeSales({ flow, index }: { flow: Flow; index: number }) {
  const [range, choose] = useState<'bar' | 'visible' | 'capture'>('visible')
  const [sort, order] = useState('time')
  const [floor, setFloor] = useState(0)
  const [page, setPage] = useState(0)
  const trades = useMemo(() => {
    // Each inspected book closes at its own timestamp. These prefix lengths
    // make filtering independent of later prints, even on historical pins.
    const sample = flow.samples[index]
    const through = sample.capture.count
    const rows = flow.prints
      .slice(through - sample[range].count, through)
      .filter((t) => t.size >= floor)
      .reverse()
    if (sort === 'size') rows.sort((a, b) => b.size - a.size)
    if (sort === 'price') rows.sort((a, b) => b.price - a.price)
    return rows
  }, [range, flow, index, floor, sort])
  const pages = Math.ceil(trades.length / pageSize),
    current = Math.max(0, Math.min(page, pages - 1))
  return (
    <>
      <div className="dm-sort">
        <select
          aria-label="Prints through cursor"
          value={range}
          onChange={(e) => {
            choose(e.target.value as typeof range)
            setPage(0)
          }}
        >
          <option value="bar">This bar</option>
          <option value="visible">Visible</option>
          <option value="capture">Capture</option>
        </select>
        <select
          aria-label="Sort observed prints"
          value={sort}
          onChange={(e) => {
            order(e.target.value)
            setPage(0)
          }}
        >
          <option value="time">Newest</option>
          <option value="size">Largest</option>
          <option value="price">Price ↓</option>
        </select>
        <label>
          Min
          <input
            type="number"
            min={0}
            step="any"
            aria-label="Tape minimum size"
            value={floor}
            onChange={(e) => {
              setFloor(Math.max(0, Number(e.target.value)))
              setPage(0)
            }}
          />
        </label>
        <span>{amount(trades.length)} prints</span>
        <Pages pages={pages} current={current} setPage={setPage} />
      </div>
      {!trades.length ? (
        <p className="tw-note">No matching trades through this book.</p>
      ) : (
        <table aria-label="Time and sales through inspected snapshot">
          <thead>
            <tr>
              <th>Time ET</th>
              <th>Price</th>
              <th>Size</th>
              <th>Venue</th>
              <th>Est. side</th>
            </tr>
          </thead>
          <tbody>
            {trades.slice(current * pageSize, (current + 1) * pageSize).map((t) => (
              <tr key={t.sequence ?? t.time} title={t.sequence ? 'Sequence ' + t.sequence : undefined}>
                <td>{stamp(t.time)}</td>
                <td className="dm-price">{quote(t.price)}</td>
                <td>{amount(t.size)}</td>
                <td>{t.exchange ?? '—'}</td>
                <td
                  className={t.side === 'buy' ? 'positive' : t.side === 'sell' ? 'negative' : 'dm-dot'}
                >
                  {t.side === 'buy' ? 'Buy' : t.side === 'sell' ? 'Sell' : 'Unknown'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
function Prices({ rows, peak }: { rows: Map<number, PriceFlow>; peak: number }) {
  const [sort, setSort] = useState('price')
  const [page, setPage] = useState(0)
  const prices = useMemo(
    () =>
      Array.from(rows.entries())
        .filter(([, v]) => v.volume.count)
        .sort(
          ([p, a], [q, b]) =>
            (sort === 'volume'
              ? sizeOf(b.volume) - sizeOf(a.volume)
              : sort === 'trades'
                ? b.volume.count - a.volume.count
                : 0) || q - p,
        ),
    [rows, sort],
  )
  const pages = Math.ceil(prices.length / pageSize),
    current = Math.min(page, pages - 1)
  if (!prices.length) return <p className="tw-note">No observed trades through this book.</p>
  return (
    <>
      <div className="dm-sort">
        <label>
          Sort
          <select
            aria-label="Sort traded prices"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value)
              setPage(0)
            }}
          >
            <option value="price">Price</option>
            <option value="volume">Volume</option>
            <option value="trades">Trades</option>
          </select>
        </label>
        <Pages pages={pages} current={current} setPage={setPage} />
      </div>
      <table aria-label="Observed trades by price">
        <thead>
          <tr>
            <th>Price</th>
            <th>Vol</th>
            <th>Trades</th>
            <th>Est. Δ</th>
            <th>Unknown</th>
          </tr>
        </thead>
        <tbody>
          {prices.slice(current * pageSize, (current + 1) * pageSize).map(([price, value]) => (
            <tr key={price}>
              <td className="dm-price">{quote(price)}</td>
              <VolumeCell data={value} peak={peak} />
              <td>{amount(value.volume.count)}</td>
              <td className={tone(delta(value.volume))}>
                {value.volume.buy || value.volume.sell ? signedAmount(delta(value.volume)) : '—'}
              </td>
              <td className="dm-dot">{label(value.volume.unknown)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export function DepthLadder({
  flow,
  index,
  options,
  hover,
}: {
  flow: Flow
  index: number
  options: LadderOptions
  hover?: number
}) {
  const { chart } = flow
  const frame = chart.columns[index]
  const { bids, asks, ratio } = totals(frame)
  const { columns, running, halfLife } = options
  const [activity, choose] = useState('book')
  const { rows, peak } = useMemo(() => profileAt(flow, index), [flow, index])
  const container = useRef<HTMLDivElement>(null)
  const quoteCount = frame.bids.length + frame.asks.length
  useLayoutEffect(() => {
    const box = container.current
    if (!box) return
    if (activity !== 'book') {
      box.scrollTop = 0
      return
    }
    const firstBid = box.querySelector<HTMLElement>('.dm-bid')
    if (firstBid && box.scrollHeight > box.clientHeight)
      box.scrollTop = firstBid.offsetTop - box.clientHeight / 2
  }, [activity, quoteCount])
  return (
    <div className="dm-book">
      <div className="dm-tabs">
        <button aria-pressed={activity === 'book'} onClick={() => choose('book')}>
          Book
        </button>
        <button aria-pressed={activity === 'prices'} onClick={() => choose('prices')}>
          Traded prices
        </button>
        <button aria-pressed={activity === 'tape'} onClick={() => choose('tape')}>
          Tape
        </button>
        <span
          title={
            'Normalized difference of displayed bid and ask sizes' +
            (halfLife ? ' weighted by distance from the best price' : '')
          }
        >
          {halfLife ? 'Weighted' : 'Book'} {pct(imbalance(frame, halfLife))}
        </span>
      </div>
      <div className="dm-total">
        <b className="positive">{label(bids)} bid</b>
        <span>
          {frame.bids.length} × {frame.asks.length} levels
        </span>
        <b className="negative">{label(asks)} ask</b>
      </div>
      <div className="dm-bars">
        <i style={{ width: ratio * 100 + '%' }} />
      </div>
      <div className="dm-table" ref={container}>
        {activity === 'tape' ? (
          <TimeSales flow={flow} index={index} />
        ) : activity === 'prices' ? (
          <Prices rows={rows} peak={peak} />
        ) : (
          <table aria-label="Displayed book by price">
            <thead>
              <tr>
                <th>{running ? 'Σ bid' : 'Bid'}</th>
                <th className="dm-price">Price</th>
                <th>{running ? 'Σ ask' : 'Ask'}</th>
                {columns.volume && <th title="Observed size traded at this price">Vol</th>}
                {columns.trades && <th title="Distinct observed prints">Trades</th>}
                {columns.changes && (
                  <th title="Observed size changes between comparable snapshots">Chg</th>
                )}
                {columns.net && (
                  <th title="Prior size minus current size since best price changed">Size Δ</th>
                )}
              </tr>
            </thead>
            <tbody>
              {(['asks', 'bids'] as const).flatMap((side) => {
                const buy = side === 'bids'
                let sum = 0
                const levels = frame[side].map(([price, size]) => {
                  sum += size
                  const shown = running ? sum : size
                  const max = running ? Math.max(bids, asks) : chart.peak
                  const value = rows.get(price)!
                  const { count, net } = value[side]
                  const duplicate = buy && price === frame.asks[0][0]
                  const valueCell = (
                    <>
                      <i style={{ width: (100 * shown) / max + '%' }} />
                      <span>{label(shown)}</span>
                    </>
                  )
                  return (
                    <tr
                      key={side + price}
                      data-focus={hover === price || undefined}
                      className={buy ? 'dm-bid' : 'dm-ask'}
                    >
                      <td className="dm-bid-size" title={buy ? amount(shown) : undefined}>
                        {buy && valueCell}
                      </td>
                      <td className="dm-price">{quote(price)}</td>
                      <td className="dm-ask-size" title={!buy ? amount(shown) : undefined}>
                        {!buy && valueCell}
                      </td>
                      {columns.volume &&
                        (duplicate ? <td>—</td> : <VolumeCell data={value} peak={peak} />)}
                      {columns.trades && <td>{duplicate ? '—' : amount(value.volume.count)}</td>}
                      {columns.changes && <td>{amount(count)}</td>}
                      {columns.net && (
                        <td
                          className="dm-quote-net"
                          title={
                            net == null
                              ? 'No comparable size since the last best-price change'
                              : amount(net)
                          }
                        >
                          {net == null ? '—' : signedAmount(net)}
                        </td>
                      )}
                    </tr>
                  )
                })
                return buy ? levels : levels.reverse()
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
