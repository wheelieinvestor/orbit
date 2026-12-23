import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Dialog } from '../components/Core.tsx'
import { get } from '../lib/data.ts'
import type { Source } from '../../shared/model.ts'
import type { Watchlist } from '../lib/store.ts'
import { validateList } from '../lib/watchlists.ts'
import { groupedLabel, profileBatch, readClassification, unlabeled, type Labels } from './industry.ts'
import { rememberProfile, useIndustries } from './useIndustries.ts'
import './industry.css'

type Props = {
  source: Source
  symbols: string[]
  close: () => void
  lists?: Watchlist[]
  onSaveList?: (name: string, symbols: string[]) => boolean
  children?: ReactNode
}

function wait(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 1000)
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

export default function IndustryDialog({ source, symbols, close, lists, onSaveList, children }: Props) {
  // Keep a fixed universe while the quote table resorts or its prices change.
  const [universe] = useState(() => [...new Set(symbols)])
  const client = useQueryClient()
  const labels = useIndustries(source)
  const [sector, chooseSector] = useState('')
  const [industry, chooseIndustry] = useState('')
  const [name, rename] = useState('')
  const [sort, order] = useState<{ key: keyof Labels | 'symbol'; asc: boolean }>({
    key: 'sector',
    asc: true,
  })
  const task = useRef<AbortController | null>(null)
  const [busy, loading] = useState(false)
  const [message, tell] = useState('')
  const next = profileBatch(universe, labels)
  const labelled = universe.filter((s) => labels.get(s)?.sector || labels.get(s)?.industry).length
  const rows = universe.map((symbol) => ({
    symbol,
    sector: groupedLabel(labels, symbol, 'sector'),
    industry: groupedLabel(labels, symbol, 'industry'),
  }))
  const first = rows.filter((row) => !sector || row.sector === sector)
  const shown = first
    .filter((row) => !industry || row.industry === industry)
    .sort(
      (a, b) =>
        (sort.asc ? 1 : -1) * a[sort.key].localeCompare(b[sort.key]) || a.symbol.localeCompare(b.symbol),
    )
  function choices(data: typeof rows, key: keyof Labels, current: string) {
    const items = [...new Set(data.map((r) => r[key]))].sort()
    if (current && !items.includes(current)) items.push(current)
    return items.map((v) => (
      <option key={v} value={v}>
        {v} ({data.filter((r) => r[key] === v).length})
      </option>
    ))
  }
  const selected = shown.map((r) => r.symbol)
  const issue = !selected.length
    ? 'Choose a group with symbols.'
    : validateList(name, lists ?? [], selected)
  function stop() {
    task.current?.abort()
    task.current = null
    loading(false)
    tell('Loading stopped. Returned labels are still available.')
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden && task.current) stop()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      task.current?.abort()
      task.current = null
    }
  }, [])
  async function load() {
    if (source !== 'aries' || document.hidden || task.current || !next.length) return
    const request = new AbortController()
    const { signal } = request
    task.current = request
    loading(true)
    try {
      for (const [i, symbol] of next.entries()) {
        if (i) await wait(signal)
        signal.throwIfAborted()
        if (document.hidden) return stop()
        tell('Loading ' + symbol + ' · ' + (i + 1) + ' of ' + next.length)
        const result = await get<unknown>(
          'company?symbol=' + encodeURIComponent(symbol) + '&mode=classification',
          signal,
        )
        signal.throwIfAborted()
        rememberProfile(client, symbol, readClassification(result, symbol))
      }
      tell('Checked ' + next.length + ' profiles. Missing labels remain unclassified.')
    } catch (e) {
      if (!signal.aborted) tell(e instanceof Error ? e.message : 'Loading stopped.')
    } finally {
      if (task.current === request) {
        task.current = null
        loading(false)
      }
    }
  }
  return (
    <Dialog title="Industry classification" wide close={close}>
      <div className="modal-body ind-body">
        <div className="ind-actions">
          {children}
          <strong>
            {labelled} of {universe.length} labeled
          </strong>
          {source === 'aries' &&
            (busy ? (
              <button className="subtle" onClick={stop}>
                Stop loading
              </button>
            ) : (
              next.length > 0 && (
                <button className="subtle" onClick={load}>
                  Load profiles ({next.length})
                </button>
              )
            ))}
        </div>
        <p>
          {source === 'demo'
            ? 'Illustrative sectors and industries for demo symbols.'
            : 'Aries company profiles · one request per symbol, up to 10 at a time in sequence. Industry uses the provider group when unavailable.'}{' '}
          {unlabeled} includes missing labels and unsupported symbols.
        </p>
        {message && <p role="status">{message}</p>}
        <div className="ind-filter">
          <label>
            Sector
            <select
              data-focus
              value={sector}
              onChange={(e) => {
                chooseSector(e.target.value)
                chooseIndustry('')
              }}
            >
              <option value="">All sectors</option>
              {choices(rows, 'sector', sector)}
            </select>
          </label>
          <label>
            Industry
            <select value={industry} onChange={(e) => chooseIndustry(e.target.value)}>
              <option value="">All industries</option>
              {choices(first, 'industry', industry)}
            </select>
          </label>
        </div>
        <div className="ind-table" tabIndex={0} role="region" aria-label="Industry results">
          <table aria-label="Industry classification">
            <thead>
              <tr>
                {(['symbol', 'sector', 'industry'] as const).map((key) => (
                  <th
                    key={key}
                    aria-sort={sort.key !== key ? 'none' : sort.asc ? 'ascending' : 'descending'}
                  >
                    <button onClick={() => order({ key, asc: sort.key !== key || !sort.asc })}>
                      {key[0].toUpperCase() + key.slice(1)}
                      {sort.key === key ? <span aria-hidden>{sort.asc ? ' ▲' : ' ▼'}</span> : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.symbol}>
                  <th scope="row">{row.symbol}</th>
                  <td>{row.sector}</td>
                  <td>{row.industry}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p>No symbols in this selection.</p>}
        </div>
        {onSaveList && lists && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!issue && !busy && onSaveList(name.trim(), selected)) close()
            }}
          >
            <input
              value={name}
              placeholder="New watchlist name"
              aria-label="New watchlist name"
              maxLength={36}
              onChange={(e) => rename(e.target.value)}
            />
            <button className="subtle" disabled={busy || !!issue}>
              Save {shown.length} symbols
            </button>
            {issue && (name || !selected.length || selected.length > 50) && <p>{issue}</p>}
          </form>
        )}
        <button type="button" className="subtle" onClick={close}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
