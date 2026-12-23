import { useState, type ReactNode } from 'react'
import { Rewind } from 'lucide-react'
import type { Bar, Interval, Session } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { Dialog } from '../components/Core.tsx'
import type { BarClock } from './chartSync.ts'
import { ProfileView } from './ProfileView.tsx'
import { SeasonalView } from './SeasonalView.tsx'

export type AnalysisMode = 'Monkey Bars' | 'Monkey Bars Expanded' | 'Seasonality'
interface Props {
  mode: AnalysisMode
  owner: Document
  close: () => void
  symbol: string
  interval: Interval
  clock: BarClock
  session: Session
  onInterval: (next: Interval) => void
  loading?: boolean
  error?: string | null
  classic?: boolean
  bars: Bar[]
  replay: ReactNode
  startReplay: () => void
}

export default function AdvancedChart({
  mode,
  owner,
  close,
  bars,
  clock,
  symbol,
  session,
  interval,
  onInterval,
  loading,
  error,
  replay,
  classic,
  startReplay,
}: Props) {
  const [view, setView] = useState<AnalysisMode>(mode)
  const seasonal = view === 'Seasonality'
  const intraday = typeof clock === 'number'
  const custom = intraday && clock + 'm' !== interval && !(clock === 60 && interval === '1h')
  const scope = [symbol, interval, clock, session].join('|')
  return (
    <Dialog owner={owner} title={symbol + ' · ' + view} close={close} wide>
      <div
        className="ct-equiv ct-analysis"
        data-classic={classic || undefined}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="eq-options ca-tools">
          <label>
            Source
            <select
              aria-label="Source interval"
              value={custom ? 'custom' : interval}
              onChange={(e) => onInterval(e.target.value as Interval)}
            >
              {custom && <option value="custom">{clock}m</option>}
              {intervals.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          {intraday && <span>{session === 'regular' ? 'RTH' : 'EXT'} · ET</span>}
          <label>
            <select
              aria-label="Chart view"
              value={view}
              onChange={(e) => setView(e.target.value as AnalysisMode)}
            >
              <option>Monkey Bars</option>
              <option>Monkey Bars Expanded</option>
              <option>Seasonality</option>
            </select>
          </label>
          {!replay && (!seasonal || !intraday) && (
            <button type="button" disabled={!!error || bars.length < 2} onClick={startReplay}>
              <Rewind size={13} />
              Replay
            </button>
          )}
          {replay && <span>Changing source ends replay</span>}
        </div>
        {replay}
        {!!error && !!bars.length && !replay && (
          <p role="status">Update unavailable · showing previous bars</p>
        )}
        {!bars.length ? (
          <p role="status">{error ?? (loading ? 'Loading…' : 'No bars available in this interval.')}</p>
        ) : seasonal ? (
          intraday ? (
            <div className="ca-hint">
              <h3>Compare years</h3>
              <p>
                Choose daily or weekly bars to align each year by date or by bar number. This changes the
                chart interval.
              </p>
              <div className="eq-options ca-tools">
                <button type="button" onClick={() => onInterval('1d')}>
                  Switch to daily
                </button>
                <button type="button" onClick={() => onInterval('1w')}>
                  Switch to weekly
                </button>
              </div>
            </div>
          ) : (
            <SeasonalView key={scope} bars={bars} weekly={clock === 'week'} />
          )
        ) : (
          <ProfileView
            key={scope}
            bars={bars}
            clock={clock}
            expanded={view === 'Monkey Bars Expanded'}
          />
        )}
      </div>
    </Dialog>
  )
}
