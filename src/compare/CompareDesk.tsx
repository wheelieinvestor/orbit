import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, X, Search, RefreshCw } from 'lucide-react'
import {
  companySymbol,
  comparisonLimit,
  demoPeers,
  labels,
  reports,
  validBasket,
  type Comparison,
  type ComparisonReport,
  type ComparisonFeed,
} from '../../shared/comparison.ts'
import type { DataResponse, Source } from '../../shared/model.ts'
import { client, get, marketUrl } from '../lib/data.ts'
import { companyOf, type DiscoveryProps } from '../discovery/market.ts'
import { checkReport } from './model.ts'
import { Report } from './Report.tsx'
import './comparison.css'

function useReport(source: Source, feed: ComparisonFeed, symbols: string[]) {
  const url = marketUrl(source, 'comparison', { feed, symbols: symbols.join(',') })
  const query = useQuery({
    queryKey: ['comparison', source, url],
    enabled: source === 'demo' && feed !== 'peers' && validBasket(symbols),
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    staleTime: Infinity,
    queryFn: async ({ signal }) =>
      checkReport(await get<DataResponse<Comparison>>(url, signal), source, feed, symbols),
  })
  useEffect(() => {
    const stop = () => {
      void client.cancelQueries({ queryKey: ['comparison', source, url], exact: true })
    }
    const hidden = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('aries:disconnect', stop)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('aries:disconnect', stop)
    }
  }, [url, source])
  return query
}
export function CompareDesk(props: DiscoveryProps) {
  return <Desk key={props.source + ':' + props.selected} {...props} />
}
function Desk({ source, selected, lists, onOpen, onSaveList }: DiscoveryProps) {
  const demo = source === 'demo'
  const [symbols, pick] = useState<string[]>(() =>
    companySymbol(selected) ? (demo ? [selected, ...demoPeers(selected).slice(0, 2)] : [selected]) : [],
  )
  const [text, type] = useState('')
  const [expanded, expand] = useState(false)
  const [kind, view] = useState<ComparisonReport>('ratios')
  const [show, toggle] = useState(false)
  const [save, saving] = useState(false)
  const [name, rename] = useState('')
  const [failed, flag] = useState(false)
  const report = useReport(source, kind, symbols)
  const peers = useReport(source, 'peers', symbols.slice(0, 1))
  const busy = report.isFetching || peers.isFetching
  const full = symbols.length >= comparisonLimit
  const valid = validBasket(symbols)
  const editing = expanded || !valid || show || save
  const query = text.trim().toUpperCase()
  const issue = !query
    ? ''
    : !companySymbol(query)
      ? 'Enter a stock ticker.'
      : symbols.includes(query)
        ? 'This ticker is already selected.'
        : ''
  function add(ticker: string) {
    if (busy || !validBasket([...symbols, ticker])) return
    pick([...symbols, ticker])
    if (!valid) expand(true)
    type('')
    flag(false)
  }
  function stop() {
    for (const [feed, list] of [
      [kind, symbols],
      ['peers', symbols.slice(0, 1)],
    ] as const) {
      const url = marketUrl(source, 'comparison', { feed, symbols: list.join(',') })
      void client.cancelQueries({ queryKey: ['comparison', source, url], exact: true })
    }
  }
  const known = [...new Set(lists.flatMap((l) => l.symbols))]
    .filter((s) => companySymbol(s) && !symbols.includes(s))
    .slice(0, 100)
  const base = symbols[0]
  const suggestions = (peers.data?.data.peers ?? []).filter((s) => !symbols.includes(s))
  return (
    <section className="cmp" aria-label="Compare companies">
      <div className="cmp-toolbar">
        <div className="cmp-feeds" role="group" aria-label="Comparison report">
          {reports.map((s) => (
            <button disabled={busy} aria-pressed={s === kind} key={s} onClick={() => view(s)}>
              {labels[s]}
            </button>
          ))}
        </div>
        <span>{demo ? 'Simulated data' : 'Aries · Manual updates'}</span>
      </div>
      <div className="cmp-picks" data-editing={editing}>
        <button
          className="cmp-edit-tickers"
          aria-expanded={editing}
          disabled={!valid}
          onClick={() => {
            if (editing) {
              toggle(false)
              saving(false)
              type('')
            }
            expand(!editing)
          }}
        >
          {editing ? 'Done' : 'Tickers'} · {symbols.length}/{comparisonLimit}
        </button>
        <div className="cmp-symbols">
          {symbols.map((s, i) => (
            <button
              key={s}
              title={companyOf(s)}
              disabled={busy}
              aria-label={'Remove ' + s}
              onClick={() => {
                pick(symbols.filter((t) => t !== s))
                if (i === 0) toggle(false)
              }}
            >
              {s}
              <X size={12} />
            </button>
          ))}
        </div>
        {!full && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              add(query)
            }}
          >
            <input
              type="text"
              list="cmp-tickers"
              maxLength={15}
              aria-label="Comparison ticker"
              placeholder="Ticker"
              value={text}
              onChange={(e) => type(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <datalist id="cmp-tickers">
              {known.map((s) => (
                <option value={s} key={s}>
                  {companyOf(s)}
                </option>
              ))}
            </datalist>
            <button aria-label="Add ticker" disabled={busy || !!issue || !query}>
              <Plus size={13} />
              Add
            </button>
          </form>
        )}
        <button
          disabled={busy || !base || (full && !show)}
          aria-expanded={show}
          onClick={() => {
            if (!show && !peers.data) void peers.refetch()
            toggle(!show)
          }}
        >
          <Search size={13} />
          {show ? 'Hide peers' : 'Find peers'}
        </button>
        <button
          disabled={busy || !valid}
          aria-expanded={save}
          onClick={() => {
            saving(!save)
            flag(false)
          }}
        >
          Save list
        </button>
        {busy ? (
          <button className="cmp-stop" onClick={stop}>
            Stop
          </button>
        ) : (
          <button className="cmp-load" disabled={!valid} onClick={() => void report.refetch()}>
            <RefreshCw size={13} />
            {report.data ? 'Refresh report' : 'Load report'}
          </button>
        )}
      </div>
      {issue && !full && <p role="status">{issue}</p>}
      {!valid && <p>Add up to {comparisonLimit} stock tickers. Indices are excluded.</p>}
      {show && base && (
        <div className="cmp-suggestions">
          <span>Peers of {base}</span>
          {peers.isFetching ? (
            <span role="status">Checking…</span>
          ) : peers.error ? (
            <span role="alert">{peers.error.message}</span>
          ) : suggestions.length ? (
            suggestions.map((s) => (
              <button disabled={busy || full} key={s} onClick={() => add(s)} title={companyOf(s)}>
                + {s}
              </button>
            ))
          ) : (
            <span>No additional peers returned.</span>
          )}
          {peers.data?.data.more && <span>First 24 only</span>}
          <button disabled={busy} onClick={() => void peers.refetch()}>
            Refresh peers
          </button>
        </div>
      )}
      {save && (
        <form
          className="cmp-suggestions"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid || !name.trim()) return
            if (onSaveList(name.trim(), symbols)) {
              saving(false)
              rename('')
              flag(false)
            } else flag(true)
          }}
        >
          <input
            maxLength={32}
            aria-label="Comparison list name"
            placeholder="List name"
            value={name}
            onChange={(e) => {
              rename(e.target.value)
              flag(false)
            }}
          />
          <button disabled={!valid || !name.trim() || busy}>Create watchlist</button>
          {failed && <span role="alert">Check for a duplicate name or a full watchlist library.</span>}
        </form>
      )}
      {report.isFetching ? (
        <p role="status">Checking {labels[kind].toLowerCase()}…</p>
      ) : report.error ? (
        <p role="alert">{report.error.message}</p>
      ) : report.data ? (
        <Report
          key={[kind, ...symbols].join('/')}
          response={report.data}
          report={kind}
          chart={(s) => onOpen(s, 'Charts')}
        />
      ) : (
        valid && (
          <div className="cmp-empty">
            <h3>{labels[kind]}</h3>
            <p>
              Choose up to {comparisonLimit} companies. Use Find peers for suggestions based on {base},
              then Load report for one dated comparison.
            </p>
          </div>
        )
      )}
    </section>
  )
}
