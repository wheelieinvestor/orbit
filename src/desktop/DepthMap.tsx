import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { streamIndex } from '../../shared/stream.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { timestamp } from '../lib/format.ts'
import { sampleTape } from '../tools/replay.ts'
import { statusLabels, useStream } from '../tools/marketStream.ts'
import { replayFrames } from './depthModel.ts'
import { DepthCapture } from './depthCapture.ts'
import { Panel } from './DepthChart.tsx'

type Props = Pick<DiscoveryProps, 'source' | 'selected' | 'quotes' | 'asOf'>
const noIndex = (
  <p className="tw-note">Index values have no order book. Select a stock or ETF for depth.</p>
)
function Connected({ symbol }: { symbol: string }) {
  const capture = useMemo(() => new DepthCapture(symbol), [symbol])
  const history = useSyncExternalStore(capture.subscribe, capture.get)
  const index = streamIndex(symbol)
  const { tape, status, stop, resume, readers } = useStream(index ? null : symbol, capture)
  const active = status === 'ready' || status === 'connecting'
  const denied = tape.blocked.includes('depth') || tape.blocked.includes('all')
  useEffect(() => {
    if (!active || denied) return
    const t = window.setInterval(() => capture.expire(), 500)
    return () => window.clearInterval(t)
  }, [active, denied, capture])
  if (index) return noIndex
  const book = history.frames.at(-1)
  const visible = active && !denied && !!book
  const reason = denied
    ? 'Level II is unavailable for this account.'
    : history.fault === 'stale'
      ? 'Last depth is over 30 seconds old.'
      : history.fault === 'future'
        ? 'Depth time is ahead of the local clock.'
        : status === 'ready' && !book
          ? (tape.venues || tape.quote ? 'Quotes only. ' : '') + 'Waiting for a two-sided Aries book…'
          : statusLabels[status]
  return (
    <Panel
      key={symbol}
      symbol={symbol}
      history={visible ? history : { frames: [], trades: [] }}
      live
      epoch={history.epoch}
      status={
        <span role="status">
          Aries · {reason}
          {visible ? ' · ' + timestamp(book.at / 1000) + (book.packetTime ? ' packet time' : '') : ''}
          {visible && book.bids.length === 1 && book.asks.length === 1 ? ' · Top level only' : ''}
          {history.trimmed ? ' · Rolling capture · oldest data dropped' : ''}
          {tape.blocked.includes('prints') || history.printsBlocked ? ' · Prints unavailable' : ''}
          {readers > 1 ? ' · ' + readers + ' views · shared stream' : ''}
        </span>
      }
      controls={
        active || status === 'hidden' ? (
          <button onClick={stop}>Stop stream</button>
        ) : status !== 'expired' ? (
          <button onClick={resume}>Reconnect</button>
        ) : null
      }
    />
  )
}

function Simulation({ selected, quotes, asOf }: Props) {
  const [playing, toggle] = useState(false)
  const [end, move] = useState(180)
  const [epoch, renew] = useState(0)
  const price = quotes.get(selected)?.last
  const tape = useMemo(
    () =>
      price ? sampleTape(selected, price, price < 1 ? 0.0001 : 0.01, 1, (asOf - 480) * 1000) : undefined,
    [selected, price, asOf],
  )
  const history = useMemo(() => replayFrames(tape?.ticks.slice(0, end) ?? []), [tape, end])
  const running = playing && !!tape && end < tape.ticks.length
  useEffect(() => {
    if (!running || !tape) return
    const timer = window.setInterval(() => {
      if (!document.hidden) move((i) => Math.min(tape.ticks.length, i + 1))
    }, 250)
    return () => window.clearInterval(timer)
  }, [running, tape])
  return (
    <Panel
      history={history}
      epoch={epoch}
      symbol={selected}
      status={<span className="tw-badge">Simulated · 4× replay</span>}
      controls={
        <>
          <button
            disabled={!tape}
            onClick={() => {
              if (end === tape?.ticks.length) {
                renew((n) => n + 1)
                move(1)
              }
              toggle(!running)
            }}
          >
            {running ? (
              <>
                <Pause size={12} /> Pause depth
              </>
            ) : (
              <>
                <Play size={12} /> Play depth
              </>
            )}
          </button>
          <button
            disabled={!tape}
            aria-label="Reset depth replay"
            onClick={() => {
              toggle(false)
              renew((n) => n + 1)
              move(1)
            }}
          >
            <RotateCcw size={12} />
          </button>
          <input
            aria-label="Replay book"
            type="range"
            min={1}
            max={tape?.ticks.length ?? 1}
            value={end}
            disabled={!tape}
            onChange={(e) => {
              toggle(false)
              if (Number(e.target.value) < end) renew((n) => n + 1)
              move(Number(e.target.value))
            }}
          />
        </>
      }
    />
  )
}
export function DepthMap(props: Props) {
  if (props.source === 'demo')
    return streamIndex(props.selected) ? noIndex : <Simulation key={props.selected} {...props} />
  if (location.protocol !== 'https:')
    return <p className="tw-note">Open the HTTPS workstation to stream Aries depth.</p>
  return <Connected symbol={props.selected} />
}
