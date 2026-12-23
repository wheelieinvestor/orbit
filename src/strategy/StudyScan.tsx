import { useEffect, useRef, useState } from 'react'
import type { Bar, Interval, Source } from '../../shared/model.ts'
import { names } from '../../shared/symbols.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { studyHistory } from './history.ts'
import { signed, tone, unitPrice } from '../lib/format.ts'
import type { Watchlist } from '../lib/store.ts'
import type { Settings } from './backtest.ts'
import { candles, maxFile, scan, firstPlot, sortRows, type ScanSort, type ScanRow } from './scan.ts'

interface Props {
  source: Source
  universe: string[]
  lists: Watchlist[]
  interval: Interval
  config: { code: string; settings: Settings }
  editing: boolean
  inspect: (row: ScanRow, csv: boolean) => void
}
export function StudyScan({ source, universe, lists, interval, config, editing, inspect }: Props) {
  const [scope, select] = useState('all')
  const [input, write] = useState('NVDA, AAPL, SPY')
  const [csv, imported] = useState<Map<string, Bar[]> | null>(null)
  const [running, start] = useState(false)
  const [rows, update] = useState<ScanRow[]>([])
  const [filter, choose] = useState('All')
  const [sorting, setSorting] = useState<{ key: ScanSort; reverse: boolean } | null>(null)
  const [note, notify] = useState('')
  const [plot, name] = useState<string | undefined>()
  const current = useRef<AbortController | null>(null)
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) current.current?.abort()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      current.current?.abort()
    }
  }, [])
  const targets =
    scope === 'file'
      ? [...(csv?.keys() ?? [])]
      : scope === 'custom'
        ? input.split(/[\s,]+/)
        : scope === 'all'
          ? [...new Set([...Object.keys(names), ...universe, ...lists.flatMap((l) => l.symbols)])]
          : (lists[Number(scope)]?.symbols ?? [])
  const filtered = rows.filter((r) => filter === 'All' || filter === r.signal)
  const visible = sorting ? sortRows(filtered, sorting.key, sorting.reverse) : filtered
  const columns: [ScanSort, string][] = [
    ['symbol', 'Symbol'],
    ['signal', 'Signal'],
    ['time', 'Last bar'],
    ['plot', plot ?? 'Plot'],
    ['gain', 'Return'],
    ['dd', 'Max DD'],
    ['closed', 'Trades'],
  ]
  function clear() {
    update([])
    notify('')
    choose('All')
  }
  async function file(f?: File) {
    clear()
    imported(null)
    if (!f) return
    start(true)
    try {
      if (f.size > maxFile) throw Error('File exceeds 5 MB.')
      const data = candles(await f.text())
      imported(data)
      notify(data.size + ' imported tickers · Files stay on this device.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Invalid file.')
    } finally {
      start(false)
    }
  }
  async function launch() {
    if (current.current) return
    clear()
    const job = new AbortController()
    current.current = job
    start(true)
    let count = 0
    try {
      name(firstPlot(config.code))
      await scan(
        targets,
        config,
        job.signal,
        (symbol, signal) =>
          scope === 'file'
            ? Promise.resolve(csv?.get(symbol) ?? [])
            : studyHistory(source, symbol, interval, signal),
        (row) => {
          count++
          update((old) => [...old, row])
        },
        source !== 'demo' && scope !== 'file',
        0,
        interval,
      )
      notify('Complete · ' + count + ' symbols checked.')
    } catch (error) {
      notify(
        job.signal.aborted
          ? 'Stopped. Partial results shown.'
          : error instanceof Error
            ? error.message
            : 'Scan interrupted.',
      )
    } finally {
      start(false)
      current.current = null
    }
  }
  return (
    <section className="sl-report" aria-label="Strategy scan">
      <div className="sl-bar">
        <select
          aria-label="Scan universe"
          disabled={running}
          value={scope}
          onChange={(e) => {
            select(e.target.value)
            clear()
          }}
        >
          <option value="all">Covered symbols</option>
          {lists.map((l, i) => (
            <option key={i} value={i}>
              {l.name}
            </option>
          ))}
          <option value="custom">Custom tickers</option>
          <option value="file">Local CSV</option>
        </select>
        {running ? (
          <button disabled={!current.current} onClick={() => current.current?.abort()}>
            Stop scan
          </button>
        ) : (
          <button className="sl-run" disabled={editing || !targets.length} onClick={launch}>
            Scan symbols
          </button>
        )}
        <select aria-label="Signal filter" value={filter} onChange={(e) => choose(e.target.value)}>
          {[
            'All',
            'Entry',
            'Exit',
            'Match',
            'No match',
            'Warm-up',
            'Study',
            'No bars',
            'Unavailable',
            '—',
          ].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      {scope === 'custom' && (
        <input
          className="sl-tickers"
          aria-label="Custom tickers"
          maxLength={8000}
          disabled={running}
          value={input}
          onChange={(e) => {
            write(e.target.value)
            clear()
          }}
        />
      )}
      {scope === 'file' && (
        <>
          <input
            type="file"
            aria-label="Local history CSV"
            accept=".csv,text/csv"
            disabled={running}
            onChange={(e) => file(e.target.files?.[0])}
          />
          <p>
            Use completed {interval} bars in time order. Header{' '}
            <code>symbol,time,open,high,low,close,volume</code>. Use YYYY-MM-DD or Unix seconds. Up to 5
            MB and 50,000 rows. Nothing is uploaded.
          </p>
        </>
      )}
      <p>
        {editing ? 'Run test to apply script edits. ' : ''}Signals use the latest sample bar. Select a
        ticker to replay that sample.{' '}
        {source !== 'demo' && scope !== 'file'
          ? 'Connected scans run one ticker at a time. Only completed bars are used.'
          : ''}
      </p>
      <div role="status" className="sl-note">
        {note ||
          (running
            ? rows.length + ' / ' + targets.length + ' checked'
            : targets.length + ' tickers · Ready')}
      </div>
      <div className="sl-scroll">
        <table aria-label="Script scan results">
          <thead>
            <tr>
              {columns.map(([key, label]) => (
                <th
                  key={key}
                  aria-sort={
                    sorting?.key === key ? (sorting.reverse ? 'descending' : 'ascending') : 'none'
                  }
                >
                  <button
                    type="button"
                    aria-label={'Sort by ' + label}
                    onClick={() =>
                      setSorting({
                        key,
                        reverse:
                          sorting?.key === key ? !sorting.reverse : key !== 'symbol' && key !== 'signal',
                      })
                    }
                  >
                    {label}
                    {sorting?.key === key ? (sorting.reverse ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.symbol}>
                <td>
                  <button
                    disabled={!r.bars.length || running}
                    onClick={() => inspect(r, scope === 'file')}
                  >
                    {r.symbol}
                  </button>
                </td>
                <td
                  className={
                    r.signal === 'Entry' || r.signal === 'Match'
                      ? 'positive'
                      : r.signal === 'Exit'
                        ? 'negative'
                        : ''
                  }
                >
                  {r.signal}
                </td>
                <td>{r.bars.length ? formatTime(r.bars.at(-1)!.time, isIntraday(interval)) : '—'}</td>
                <td>{unitPrice(r.plot)}</td>
                <td className={tone(r.gain)}>{signed(r.gain, '%')}</td>
                <td>{signed(r.dd, '%')}</td>
                <td>{r.closed ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > 0 && visible.length === 0 && <p>No matches in the completed rows.</p>}
      </div>
    </section>
  )
}
