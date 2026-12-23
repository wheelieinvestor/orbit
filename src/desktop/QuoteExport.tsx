import { marketName } from '../../shared/model.ts'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { DiscoveryProps } from '../discovery/market.ts'
import { Dialog } from '../components/Core.tsx'
import { watchLabel } from '../lib/watchlists.ts'
import {
  excelLookup,
  linkSnapshot,
  quoteTable,
  requireSnapshot,
  type LocalQuoteFile,
  type Sheet,
} from './quoteFile.ts'

type PickerWindow = Window & {
  showOpenFilePicker?: (options: {
    multiple: false
    excludeAcceptAllOption: true
    types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<LocalQuoteFile[]>
}
type Review = {
  plan: Sheet
  table: ReturnType<typeof quoteTable>
  downloaded?: boolean
  file?: LocalQuoteFile
}
type Feed = Pick<DiscoveryProps, 'quotes' | 'source' | 'error' | 'loading' | 'closeDate'>

function ExcelCell({ plan, table }: Review) {
  const fields = plan.columns.filter((field) => field !== 'lastTime')
  const [symbol, selectSymbol] = useState(plan.symbols[0])
  const [field, selectField] = useState(fields[0])
  const [message, say] = useState({ formula: '', text: '' })
  const formula = excelLookup(plan, symbol, field)
  if (!formula) return null
  const cell = table.rows[plan.symbols.indexOf(symbol)][table.header.indexOf(watchLabel(field, false))]
  async function copyFormula(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      say({ formula: text, text: 'Formula copied. Paste it on a different sheet.' })
    } catch {
      say({ formula: text, text: 'Clipboard unavailable. Select and copy the formula below.' })
    }
  }
  return (
    <details className="qv-excel">
      <summary>Link an Excel cell</summary>
      <div>
        <p>
          In a separate workbook, name an empty sheet <b>OrbitQuotes</b>. Import this CSV or paste the
          table at A1. Keep the headers and the Symbol column in A.
        </p>
        <div className="qv-file-actions">
          <label>
            Symbol
            <select
              value={symbol}
              aria-label="Excel symbol"
              onChange={(e) => selectSymbol(e.currentTarget.value)}
            >
              {plan.symbols.map((ticker) => (
                <option key={ticker}>{ticker}</option>
              ))}
            </select>
          </label>
          <label>
            Field
            <select
              value={field}
              aria-label="Excel field"
              onChange={(e) => selectField(fields[e.currentTarget.selectedIndex])}
            >
              {fields.map((key) => (
                <option key={key} value={key}>
                  {watchLabel(key, false)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <strong>
          {plan.source === 'demo' ? 'Simulated' : marketName(plan.source)} · {symbol} ·{' '}
          {watchLabel(field, false)} · {cell || 'Unavailable'}
        </strong>
        <p>
          Paste the formula on another sheet. It reads this workbook only. Refresh the table in Excel to
          see changes. Missing numbers or a different source return #N/A. Prices can be stale.
        </p>
        <div className="qv-file-actions">
          <button type="button" onClick={() => void copyFormula(formula)}>
            Copy Excel formula
          </button>
        </div>
        {message.formula === formula && <span role="status">{message.text}</span>}
        <textarea
          aria-label="Excel formula"
          readOnly
          rows={3}
          value={formula}
          onFocus={(e) => e.currentTarget.select()}
        />
        <small>
          English Excel with comma separators. CSV and Copy table always contain values only.
        </small>
      </div>
    </details>
  )
}

export function QuoteExport({
  feed,
  symbols,
  columns,
  custom,
  omitLabels,
}: {
  feed: Feed
  symbols: string[]
  columns: Sheet['columns']
  custom?: Sheet['custom']
  omitLabels?: boolean
}) {
  const [review, show] = useState<Review | null>(null)
  const [note, say] = useState('')
  const [active, setActive] = useState('')
  const [waiting, wait] = useState(false)
  const latest = useRef<Feed>(feed)
  const job = useRef<{ guard: AbortController; timer?: number } | null>(null)
  const stop = useCallback((message = '') => {
    job.current?.guard.abort()
    window.clearInterval(job.current?.timer)
    job.current = null
    setActive('')
    show(null)
    wait(false)
    say(message)
  }, [])
  useLayoutEffect(() => {
    latest.current = feed
    if (job.current && feed.error) stop('CSV stopped. Quotes are unavailable.')
  }, [feed, stop])
  useLayoutEffect(() => {
    const leave = () => {
      if (job.current) stop('CSV stopped when you left Quotes.')
    }
    const hide = () => {
      if (document.hidden) leave()
    }
    window.addEventListener('aries:disconnect', leave)
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('aries:disconnect', leave)
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', hide)
      job.current?.guard.abort()
      window.clearInterval(job.current?.timer)
      job.current = null
    }
  }, [stop])

  function preview() {
    say('')
    try {
      const plan = {
        symbols: [...symbols],
        columns: [...columns],
        source: feed.source,
        closeDate: feed.closeDate,
        custom: custom ? new Map(custom) : undefined,
      }
      show({ plan, table: quoteTable(plan, feed.quotes) })
    } catch {
      say('Quotes changed. Wait for the table to finish updating.')
    }
  }
  function download(item: Review) {
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([item.table.csv], { type: 'text/csv;charset=utf-8' }))
    link.href = url
    link.download = 'Orbit-quotes-' + item.plan.source + '-' + Date.now() + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    show({ ...item, downloaded: true, file: undefined })
    say('Snapshot prepared. Check your downloads.')
  }
  async function copy(item: Review) {
    try {
      await navigator.clipboard.writeText(item.table.tsv)
      say('Table copied. Paste it into a spreadsheet.')
    } catch {
      say('Clipboard unavailable. Download the CSV instead.')
    }
  }
  async function choose(item: Review) {
    const picker = window as PickerWindow
    if (!picker.showOpenFilePicker || job.current) return
    const guard = new AbortController()
    job.current = { guard }
    wait(true)
    try {
      const [file] = await picker.showOpenFilePicker({
        multiple: false,
        excludeAcceptAllOption: true,
        types: [{ description: 'Orbit quote snapshot', accept: { 'text/csv': ['.csv'] } }],
      })
      guard.signal.throwIfAborted()
      await requireSnapshot(file, item.table.csv)
      if (!guard.signal.aborted) {
        show({ ...item, file })
        say('Snapshot verified. Allow this tab to replace it as quotes change.')
      }
    } catch (e) {
      if (!guard.signal.aborted)
        say(
          e instanceof DOMException && e.name === 'AbortError'
            ? 'File selection canceled.'
            : 'Choose the unchanged CSV you just downloaded.',
        )
    } finally {
      if (!guard.signal.aborted) {
        job.current = null
        wait(false)
      }
    }
  }
  async function start({ plan, table, file }: Review) {
    if (!file || job.current) return
    const guard = new AbortController()
    const signal = guard.signal
    job.current = { guard }
    wait(true)
    try {
      if ((await file.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error()
      signal.throwIfAborted()
      const write = linkSnapshot(file, table.csv, signal)
      const tick = async () => {
        if (signal.aborted) return
        const current = latest.current
        if (
          document.hidden ||
          current.source !== plan.source ||
          current.error ||
          current.loading ||
          current.closeDate !== plan.closeDate
        ) {
          stop('CSV stopped. Review the current market session and quotes.')
          return
        }
        try {
          const changed = await write(quoteTable(plan, current.quotes).csv)
          if (changed && !signal.aborted) say('CSV updated ' + new Date().toLocaleTimeString())
        } catch {
          if (!signal.aborted) stop('CSV stopped. Check for file edits, lost access or missing quotes.')
        }
      }
      await tick()
      if (signal.aborted) return
      job.current.timer = window.setInterval(tick, 15000)
      setActive(plan.symbols.length + (plan.symbols.length === 1 ? ' symbol' : ' symbols'))
      wait(false)
      show(null)
      say('Watching this snapshot for quote changes.')
    } catch {
      if (!signal.aborted) stop('CSV access unavailable. Your snapshot still works.')
    }
  }
  const picker = typeof (window as PickerWindow).showOpenFilePicker === 'function'
  return (
    <>
      {active ? (
        <button
          type="button"
          onClick={() => stop('CSV stopped. The last snapshot stays on your device.')}
        >
          Stop CSV · {active}
        </button>
      ) : (
        <button type="button" onClick={preview} disabled={!symbols.length}>
          Export data
        </button>
      )}
      {note && !review && (
        <span className="qv-export-note" role="status">
          {note}
        </span>
      )}
      {review && (
        <Dialog title="Export quotes" close={() => stop()}>
          <section className="qv-export">
            <strong>
              {review.plan.source === 'demo' ? 'Simulated' : marketName(review.plan.source)} ·{' '}
              {review.table.rows.length} priced {review.table.rows.length === 1 ? 'row' : 'rows'} ·{' '}
              {review.plan.closeDate ? 'Close on ' + review.plan.closeDate : 'Quote snapshot'}
            </strong>
            <p>
              The preview freezes the filtered rows and column order. Percentages use percentage points.
              Times are UTC. Empty cells have no value.
              {omitLabels && ' Custom text labels are excluded from exports.'}
            </p>
            <div className="qv-preview" tabIndex={0} role="region" aria-label="Spreadsheet preview">
              <table>
                <thead>
                  <tr>
                    {review.table.header.map((field) => (
                      <th key={field}>{field}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {review.table.rows.map((row) => (
                    <tr key={row[0]}>
                      {row.map((cell, i) => (
                        <td key={i}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="qv-file-actions">
              <button type="button" disabled={waiting} onClick={() => download(review)}>
                Download CSV
              </button>
              <button type="button" disabled={waiting} onClick={() => void copy(review)}>
                Copy table
              </button>
            </div>
            <ExcelCell {...review} />
            <strong>Optional local updates</strong>
            {picker ? (
              <>
                <p>
                  Download the CSV, then select that same file. Orbit checks the original symbols every
                  15 seconds while Quotes stays visible. It replaces the file only when the displayed
                  data changes. Switching tabs stops updates. Refresh your spreadsheet separately.
                </p>
                {review.plan.custom && <p>The custom column stays at its snapshot value.</p>}
                {review.plan.source === 'demo' && (
                  <p>Demo prices are fixed. The file will stay the same.</p>
                )}
                <div className="qv-file-actions">
                  {review.file ? (
                    <button
                      type="button"
                      disabled={waiting || !!feed.error || feed.loading}
                      onClick={() => void start(review)}
                    >
                      Allow CSV updates
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!review.downloaded || waiting}
                      onClick={() => void choose(review)}
                    >
                      Select downloaded CSV
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p>
                This browser supports snapshots only. Use a desktop browser with local file access for
                updates.
              </p>
            )}
            {note && <p role="status">{note}</p>}
          </section>
        </Dialog>
      )}
    </>
  )
}
