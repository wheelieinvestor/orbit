import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Source } from '../../shared/model.ts'
import { emptyTape, maxPrints, streamIndex } from '../../shared/stream.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { Dialog } from '../components/Core.tsx'
import { useViewDocument } from '../components/viewDocument.ts'
import { demoView } from '../desktop/tapeModel.ts'
import { compact, time } from '../lib/format.ts'
import { statusLabels, useStream } from '../tools/marketStream.ts'
import { sampleTape } from '../tools/replay.ts'
import { display, validClock } from './levels.ts'
import { observedVolume, openAtPrice, type PaperHolding } from './volume.ts'

const empty = observedVolume(emptyTape(), '', 0)
const Volume = createContext(empty)
const sampleFrame = 180

function short(value: number) {
  const magnitude = Math.abs(value)
  if (magnitude > 0 && magnitude < 0.01) return '<0.01'
  return magnitude < 10000 ? String(+magnitude.toFixed(2)) : compact(magnitude)
}

export function PaperPL({
  position,
  symbol,
  level,
}: {
  position?: PaperHolding
  symbol: string
  level: number
}) {
  const value = openAtPrice(position, symbol, level)
  if (value === null)
    return (
      <span className="ld-stat-empty" title="Paper position unavailable">
        —
      </span>
    )
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  const label = 'Paper P/L Open at ' + display(level) + ' · ' + sign + '$' + Math.abs(value).toFixed(4)
  return (
    <span className={value > 0 ? 'positive' : value < 0 ? 'negative' : ''} title={label}>
      {sign}
      {value === 0 || (Math.abs(value) >= 0.01 && Math.abs(value) < 1000)
        ? Math.abs(value).toFixed(2)
        : short(value)}
    </span>
  )
}

export function VolumeCell({ level }: { level: number }) {
  const data = useContext(Volume)
  const row = data.levels.get(level)
  if (!row || row.volume === null)
    return (
      <span className="ld-stat-empty" title="No usable volume at this level">
        —
      </span>
    )
  const label =
    row.volume +
    ' volume · ' +
    row.count +
    (row.count === 1 ? ' print' : ' prints') +
    ' at ' +
    display(level) +
    ' · Last ' +
    time(row.last / 1000) +
    ' ET'
  return (
    <span className="ld-volume" title={label}>
      <i style={{ width: (100 * row.volume) / data.peak + '%' }} />
      <b>{short(row.volume)}</b>
    </span>
  )
}

function VolumeDetails({
  symbol,
  levels,
  status,
  center,
  close,
}: {
  symbol: string
  levels: number[]
  status: string
  center: (level: number) => void
  close: () => void
}) {
  const data = useContext(Volume)
  const plotted = new Set(levels)
  const rows = [...data.levels].sort(([a], [b]) => b - a)
  return (
    <Dialog title={'Volume by price · ' + symbol} close={close}>
      <div className="modal-body ld-volume-details">
        <p>{status}</p>
        <p>
          Partial coverage of the last 30 seconds, limited to the {maxPrints} most recent reports. Each
          row totals the sizes reported at that exact price. Daily volume, displayed bids and asks, and
          your paper fills are separate.
        </p>
        {rows.length > 0 && (
          <>
            <div className="ld-volume-scroll">
              <table aria-label={symbol + ' observed trades by price'}>
                <thead>
                  <tr>
                    <th>Price</th>
                    <th>Volume</th>
                    <th>Prints</th>
                    <th>Last ET</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([price, row]) => (
                    <tr key={price}>
                      <td>
                        <button
                          type="button"
                          aria-label={'Center on observed price ' + display(price)}
                          onClick={() => {
                            center(price)
                            close()
                          }}
                        >
                          {display(price)}
                        </button>
                        {!plotted.has(price) && (
                          <span title="Between steps or outside the ladder"> *</span>
                        )}
                      </td>
                      <td>{row.volume ?? '—'}</td>
                      <td>{row.count}</td>
                      <td>{time(row.last / 1000)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.some(([price]) => !plotted.has(price)) && (
              <p>
                * Outside the current range or between steps. Select a price to center on its exact
                level.
              </p>
            )}
            <p>
              Bars compare volume with the largest observed total. A dash means volume is unavailable.
            </p>
          </>
        )}
        {data.outside > 0 && (
          <p>{data.outside} reports omitted because their prices exceed ladder precision.</p>
        )}
        <div className="actions">
          <button type="button" className="action" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </Dialog>
  )
}

interface Props {
  children: ReactNode
  enabled: boolean
  symbol: string
  source: Source
  streamSymbol: string | null
  asOf: number
  price: number | null
  levels: number[]
  center: (level: number) => void
}

// Only the status line and volume cells subscribe to the changing tape. In
// particular, a print cannot rebuild, reorder or recenter the staging buttons.
export function VolumeScope({
  children,
  enabled,
  symbol,
  source,
  streamSymbol,
  asOf,
  price,
  levels,
  center,
}: Props) {
  const owner = useViewDocument()
  const [details, inspect] = useState(false)
  const [hidden, hide] = useState(owner.hidden || document.hidden)
  useLayoutEffect(() => {
    if (!enabled) return
    const check = () => hide(owner.hidden || document.hidden)
    check()
    owner.addEventListener('visibilitychange', check)
    if (owner !== document) document.addEventListener('visibilitychange', check)
    return () => {
      owner.removeEventListener('visibilitychange', check)
      if (owner !== document) document.removeEventListener('visibilitychange', check)
    }
  }, [enabled, owner])

  const demo = source === 'demo'
  const reason =
    source === 'public'
      ? 'Trade prints are unavailable with Public'
      : !enabled || streamSymbol === null || hidden
        ? 'Paused while hidden'
        : !isSymbol(symbol) || streamIndex(symbol)
          ? 'Choose a stock or ETF'
          : !demo && symbol !== streamSymbol
            ? 'Match the desk symbol to start volume'
            : !demo && location.protocol !== 'https:'
              ? 'Use the HTTPS desk for volume'
              : null
  const connect = !reason && !demo
  const { tape, status, readers, resume, stop } = useStream(connect ? symbol : null, undefined, true)
  const release = useEffectEvent(stop)
  useLayoutEffect(() => {
    if (!connect) release()
  }, [connect])
  const active = status === 'ready' || status === 'connecting' || status === 'hidden'
  const [clock, tick] = useState(Date.now)
  useEffect(() => {
    if (status !== 'ready') return
    const timer = window.setInterval(() => tick(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [status])
  const sample = useMemo(() => {
    if (!demo || reason || !price || price <= 0 || !validClock(asOf)) return null
    // Match the initial paused frame in the demo Time & Sales gadget.
    const { ticks } = sampleTape(symbol, price, price < 1 ? 0.0001 : 0.01, 1, (asOf - 480) * 1000)
    const frame = demoView(symbol, ticks, sampleFrame)
    return { data: observedVolume(frame.tape, symbol, frame.now), now: frame.now }
  }, [demo, reason, price, symbol, asOf])
  // Quote and depth-only batches retain the same prints array. Keep the cell
  // context stable until a print arrives, permissions change or the clock ticks.
  const { prints } = tape
  const denied = tape.blocked.includes('prints') || tape.blocked.includes('all')
  const data = useMemo(() => {
    if (sample) return sample.data
    if (!connect || status !== 'ready') return empty
    return observedVolume(
      { prints, blocked: denied ? ['prints'] : [] },
      symbol,
      Math.max(clock, Date.now()),
    )
  }, [sample, connect, status, prints, denied, symbol, clock])
  const caption = demo ? 'Simulated' : source === 'public' ? 'Public' : 'Aries'
  const message =
    reason ??
    (demo
      ? sample
        ? 'Sample · ' + time(sample.now / 1000) + ' ET'
        : 'Waiting for a demo price'
      : status !== 'ready'
        ? statusLabels[status]
        : data.blocked
          ? 'Trade reports unavailable'
          : (data.outside && !data.prints
              ? 'Prices beyond precision'
              : data.prints
                ? data.prints + (data.prints === 1 ? ' print' : ' prints')
                : 'No recent prints') + (readers > 1 ? ' · ' + readers + ' views' : ''))
  return (
    <Volume.Provider value={data}>
      {enabled && (
        <div className="ld-tape">
          <div>
            <strong>{caption} · Partial 30s</strong>
            <span>{message}</span>
          </div>
          {connect &&
            (active ? (
              <button type="button" aria-label="Stop ladder volume" onClick={stop}>
                Stop
              </button>
            ) : (
              status !== 'expired' && (
                <button type="button" aria-label="Start ladder volume" onClick={resume}>
                  Start
                </button>
              )
            ))}
          <button
            type="button"
            aria-label={'View ' + symbol + ' volume by price'}
            onClick={() => inspect(true)}
          >
            Details
          </button>
        </div>
      )}
      {children}
      {enabled && details && streamSymbol !== null && (
        <VolumeDetails
          symbol={symbol}
          levels={levels}
          status={caption + ' · ' + message}
          center={center}
          close={() => inspect(false)}
        />
      )}
    </Volume.Provider>
  )
}
