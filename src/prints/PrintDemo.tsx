import { useEffect, useRef, useState } from 'react'
import { ChartCandlestick, FileUp, Pause, Play, SkipForward } from 'lucide-react'
import type { DiscoveryProps } from '../discovery/market.ts'
import type { Print } from '../../shared/stream.ts'
import { streamIndex } from '../../shared/stream.ts'
import { PrintCapture } from './bars.ts'
import { PrintChart } from './PrintChart.tsx'
import { fileLimit, readPrints, samplePrints, schema } from './import.ts'

function Player({ symbol, rows, local }: { symbol: string; rows: Print[]; local: boolean }) {
  const [capture] = useState(() => {
    const book = new PrintCapture(symbol)
    book.receive(rows)
    return book
  })
  const [count, set] = useState(rows.length)
  const [speed, pace] = useState(20)
  const [running, play] = useState(false)
  const head = useRef(rows.length)
  function seek(n: number) {
    play(false)
    if (n < head.current) capture.rewind()
    capture.receive(rows.slice(n < head.current ? 0 : head.current, n))
    head.current = n
    set(n)
  }
  useEffect(() => {
    if (!running) return
    const pause = () => {
      if (document.hidden) play(false)
    }
    const timer = setInterval(() => {
      if (document.hidden) {
        play(false)
        return
      }
      const n = Math.min(rows.length, head.current + speed)
      capture.receive(rows.slice(head.current, n))
      head.current = n
      set(n)
      if (n === rows.length) play(false)
    }, 200)
    document.addEventListener('visibilitychange', pause)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', pause)
    }
  }, [running, speed, rows, capture])
  return (
    <>
      <div className="pc-play">
        <button
          onClick={() => {
            if (count === rows.length) seek(0)
            play(!running)
          }}
        >
          {running ? <Pause size={14} /> : <Play size={14} />}
          {running ? 'Pause' : count === rows.length ? 'Replay' : 'Play'}
        </button>
        <button
          aria-label="Step one print"
          disabled={count === rows.length}
          onClick={() => seek(count + 1)}
        >
          <SkipForward size={14} />
        </button>
        <select
          value={speed}
          aria-label="Print replay speed"
          onChange={(e) => pace(Number(e.target.value))}
        >
          {[1, 5, 20, 100, 500].map((n) => (
            <option value={n} key={n}>
              {n * 5} prints/s
            </option>
          ))}
        </select>
        <input
          type="range"
          aria-label="Replay through print"
          min={0}
          max={rows.length}
          value={count}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <small>
          {count} / {rows.length} · {local ? 'Local CSV' : 'Simulated prints'}
        </small>
      </div>
      <PrintChart capture={capture} symbol={symbol} replay local={local} />
    </>
  )
}
function Sample({ symbol, last, at }: { symbol: string; last: number | null | undefined; at: number }) {
  const [data, replace] = useState(() => ({
    rows: samplePrints(symbol, last, at),
    version: 0,
    local: false,
  }))
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function load(file: File) {
    wait(true)
    report('')
    try {
      if (file.size > fileLimit) throw Error('Use a CSV file up to 4 MB.')
      const rows = readPrints(await file.text(), symbol)
      replace((old) => ({ rows, version: old.version + 1, local: true }))
    } catch (e) {
      report(
        (e instanceof Error ? e.message : 'Could not read the CSV.') +
          ' The current chart is unchanged.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <div className="tw-page pc-demo">
      <div className="tw-actions">
        <ChartCandlestick size={15} />
        <strong>{symbol}</strong>
        <button disabled={busy} onClick={() => input.current?.click()}>
          <FileUp size={14} /> Import prints
        </button>
        <input
          type="file"
          hidden
          aria-label="Trade prints CSV"
          ref={input}
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void load(file)
          }}
        />
        {data.local && (
          <button
            disabled={busy}
            onClick={() => {
              report('')
              replace((old) => ({
                rows: samplePrints(symbol, last, at),
                version: old.version + 1,
                local: false,
              }))
            }}
          >
            Use sample
          </button>
        )}
        <span className="tw-badge">{data.local ? 'Local CSV · Unverified' : 'Demo · Simulated'}</span>
      </div>
      {error && (
        <p role="alert" className="tw-error">
          {error}
        </p>
      )}
      <Player key={data.version} symbol={symbol} rows={data.rows} local={data.local} />
      <details>
        <summary>Trade print CSV guide</summary>
        Your file stays in this tab. Choose {symbol} prints for one Eastern date, oldest first. Use up to
        30,000 rows and 4 MB. No quotes or thousands separators.
        <br />
        <code>{schema}</code>
        <br />
        <code>{symbol},2026-12-15T15:30:00.125Z,100.15,200,XNAS,1</code>
        <br />
        Use UTC timestamps ending in Z or 13-digit Unix milliseconds. Include positive price and size, an
        uppercase venue code, and a unique sequence of 1–22 digits. Changing symbol or leaving this tool
        clears your file.
      </details>
    </div>
  )
}
export function PrintDemo({
  selected,
  source,
  quotes,
  asOf,
}: Pick<DiscoveryProps, 'selected' | 'source' | 'quotes' | 'asOf'>) {
  if (source !== 'demo') return null
  if (streamIndex(selected))
    return <p className="tw-note">Index values have no execution prints. Select a stock or ETF.</p>
  return <Sample key={selected} symbol={selected} last={quotes.get(selected)?.last} at={asOf} />
}
