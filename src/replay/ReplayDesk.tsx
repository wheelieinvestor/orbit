import { marketName } from '../../shared/model.ts'
import { useEffect, useRef, useState } from 'react'
import { Clock3, FileUp, Play } from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import type { Watchlist } from '../lib/store.ts'
import { history } from '../strategy/history.ts'
import { maxFile } from '../strategy/scan.ts'
import { basketCap, fileTape, loadBasket, periods, type ReplayTape, type Resolution } from './tape.ts'
import { ReplayWindow } from './ReplayWindow.tsx'
import './replay.css'

interface Props {
  source: Source
  symbol: string
  lists: Watchlist[]
}
export function ReplayDesk(props: Props) {
  return <ReplaySetup key={props.source} {...props} />
}
function ReplaySetup({ source, symbol, lists }: Props) {
  const [symbols, setSymbols] = useState(() => [...new Set([symbol, 'SPY', 'AAPL'])].join(', '))
  const [period, setPeriod] = useState<Resolution>('5m')
  const [tape, setTape] = useState<ReplayTape | null>(null)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const hide = () => {
      if (document.hidden) pending.current?.abort()
    }
    const disconnect = () => {
      pending.current?.abort()
      setTape(null)
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('aries:disconnect', disconnect)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('aries:disconnect', disconnect)
      pending.current?.abort()
      pending.current = null
    }
  }, [source])

  async function load(file?: File) {
    if (pending.current || tape) return
    const control = new AbortController()
    pending.current = control
    setError('')
    setLoading(file ? 'Reading CSV…' : 'Preparing history…')
    try {
      if (file && file.size > maxFile) throw Error('Select a CSV file up to 5 MB.')
      const localText = file ? await file.text() : undefined
      control.signal.throwIfAborted()
      const result =
        localText !== undefined
          ? fileTape(localText)
          : await loadBasket(source, symbols, period, control.signal, history, (name, i, total) =>
              setLoading('Loading ' + name + ' · ' + i + ' / ' + total),
            )
      control.signal.throwIfAborted()
      setTape(result)
    } catch (e) {
      if (pending.current === control) {
        const note = e instanceof Error ? e.message : ''
        setError(
          control.signal.aborted
            ? 'Replay load stopped.'
            : file && e instanceof DOMException
              ? 'Could not read that file.'
              : note.replace('500 symbols', 'six symbols') || 'Could not load this replay.',
        )
      }
    } finally {
      if (pending.current === control) {
        pending.current = null
        setLoading('')
      }
    }
  }
  const busy = !!loading
  return (
    <>
      <div className="tw-page mr-setup">
        <div className="tw-actions">
          <Clock3 size={16} />
          <b>Market replay</b>
          <span className="tw-badge">Simulation only · $100,000 starting cash</span>
        </div>
        <div className="tw-body">
          <section className="tw-panel">
            <h3>
              {source === 'demo' ? 'Simulated history' : marketName(source) + ' history'}{' '}
              <small>Regular session · 1–6 symbols</small>
            </h3>
            <form
              className="mr-pick"
              onSubmit={(e) => {
                e.preventDefault()
                void load()
              }}
            >
              <label className="mr-wide">
                Symbols
                <input
                  aria-label="Replay symbols"
                  value={symbols}
                  disabled={busy}
                  onChange={(e) => setSymbols(e.target.value)}
                  maxLength={180}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label>
                Use watchlist
                <select
                  aria-label="Replay watchlist"
                  disabled={busy || !lists.length}
                  value=""
                  onChange={(e) => {
                    const list = lists[Number(e.target.value)]
                    if (list) setSymbols(list.symbols.slice(0, basketCap).join(', '))
                  }}
                >
                  <option value="" disabled>
                    First six symbols
                  </option>
                  {lists.map((l, i) => (
                    <option key={i} value={i}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Interval
                <select
                  aria-label="Replay interval"
                  value={period}
                  disabled={busy}
                  onChange={(e) => setPeriod(e.target.value as Resolution)}
                >
                  {periods.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <button className="tw-primary mr-wide" disabled={busy}>
                <Play size={14} /> Load replay
              </button>
            </form>
            <p className="tw-note">
              {source === 'demo'
                ? 'Prices in the demo are generated.'
                : 'Reads one symbol at a time. Available dates depend on the interval and your data access.'}{' '}
              Up to 2,500 bars per symbol.
            </p>
          </section>
          <section className="tw-panel">
            <h3>
              Local history <small>CSV · up to 5 MB</small>
            </h3>
            <p className="tw-note">
              Keep the file on this device. Include the following header with one row per completed bar,
              oldest first for each symbol.
            </p>
            <code>symbol,time,open,high,low,close,volume</code>
            <p className="tw-note">
              Use daily dates (2026-12-18) or intraday bar ends in UTC (2026-12-18T14:35:00Z). Use the
              same format throughout.
            </p>
            <input
              type="file"
              ref={fileInput}
              hidden
              aria-label="Replay CSV file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void load(file)
              }}
            />
            <button className="mr-import" onClick={() => fileInput.current?.click()} disabled={busy}>
              <FileUp size={14} />
              Import replay CSV
            </button>
          </section>
        </div>
        {busy && (
          <div className="tw-actions" role="status">
            {loading}
            <button onClick={() => pending.current?.abort()}>Stop loading</button>
          </div>
        )}
        {error && (
          <p className="tw-error" role="alert">
            {error}
          </p>
        )}
        <section className="tw-panel mr-guide">
          <h3>How replay works</h3>
          <p className="tw-note">
            Start at the first bar or jump to a date and time. Every symbol follows one clock. The chart,
            volume and moving average use completed bars only.
          </p>
          <p className="tw-note">
            Practice share or dollar orders with a separate cash balance. Market orders support
            fractional shares. For market or limit on close, choose intraday bars and enter before the
            final 15 minutes. Rewinding erases later instructions. Closing discards the session.
          </p>
          <p className="tw-note">
            Replay never sends orders or modifies your regular paper account. Bars do not include
            individual prints or order book depth.
          </p>
        </section>
      </div>
      {tape && (tape.source === 'file' || tape.source === source) && (
        <ReplayWindow tape={tape} close={() => setTape(null)} />
      )}
    </>
  )
}
