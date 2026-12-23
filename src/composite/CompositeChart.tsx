import { marketName } from '../../shared/model.ts'
import { useEffect, useId, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookMarked, ChartCandlestick, Plus, RefreshCw, Trash2, SlidersHorizontal } from 'lucide-react'
import type { Interval, Session, Source } from '../../shared/model.ts'
import { intervals, isSymbol } from '../../shared/symbols.ts'
import { Dialog } from '../components/Core.tsx'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { now, timestamp } from '../lib/format.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { maxExpression, tickerText } from './expression.ts'
import { historyReader } from './history.ts'
import {
  codeOf,
  historyWarning,
  loadComposite,
  maxSaved,
  readSaved,
  recipe,
  type CompositeResult,
  type Recipe,
} from './model.ts'
import { SpreadPlot } from './SpreadPlot.tsx'
import './composite.css'

export type CompositeProps = {
  source: Source
  symbol: string
  interval?: Interval
  session?: Session
  classic?: boolean
  owner?: Document
  close?: () => void
}

const sample = (symbol: string) =>
  isSymbol(symbol) ? tickerText(symbol) + (symbol === 'SPY' ? '-QQQ' : '-SPY') : 'QQQ-SPY'
function summary(item: Recipe) {
  return item.text + ' · ' + item.interval + (item.session === 'extended' ? ' EXT' : '')
}

function Reading({ source, result }: { source: Source; result: CompositeResult }) {
  const [clock, tick] = useState(now)
  useEffect(() => {
    if (source === 'demo') return
    const timer = window.setInterval(() => tick(now()), 10000)
    return () => window.clearInterval(timer)
  }, [source])
  const age = Math.floor((clock - result.asOf) / 60)
  const latest = result.bars.at(-1)!
  const warning = historyWarning(latest.time, source === 'demo' ? result.asOf : clock, result.recipe)
  return (
    <div className="cx-source">
      <strong>{source === 'demo' ? 'Simulated' : marketName(source) + ' snapshot'}</strong>
      <span className="cx-read">Read {timestamp(result.asOf)}</span>
      <span className="cx-short">
        {result.recipe.interval} · {result.recipe.session === 'extended' ? 'EXT' : 'RTH'} · Analysis only
      </span>
      {source !== 'demo' && (
        <span className={age >= 2 ? 'cx-warn' : ''}>
          {age >= 1 ? age + ' min ago' : 'under 1 min ago'} · manual refresh
        </span>
      )}
      <span className="cx-through">
        Last shared {formatTime(latest.time, isIntraday(result.recipe.interval))}
      </span>
      {result.missing > 0 && (
        <span className="cx-warn">
          {result.missing.toLocaleString('en-US')} unmatched {result.missing === 1 ? 'time' : 'times'}{' '}
          skipped
        </span>
      )}
      {result.unmatchedLatest && <span className="cx-warn">Latest component times differ</span>}
      {warning && <span className="cx-warn">{warning}</span>}
    </div>
  )
}

function Desk({
  source,
  symbol,
  interval: original = '1d',
  session: originalSession = 'regular',
  classic,
  close,
}: CompositeProps) {
  const id = useId()
  const [text, setText] = useState(() => sample(symbol))
  const [interval, setInterval] = useState(original)
  const [session, setSession] = useState<Session>(isIntraday(original) ? originalSession : 'regular')
  const [saved, persist, failed] = useDeskValue('composite.saved.v1.' + source, readSaved)
  const [pending, ask] = useState('')
  const [expanded, expand] = useState(false)
  const [message, notify] = useState('')
  const [invalid, fail] = useState('')
  // Only a built-in demo example can run when this panel opens. Loading a
  // saved item edits local fields and never runs a query, even in the demo.
  const [active, select] = useState<Recipe | null>(() =>
    source === 'demo' ? recipe(text, original, session) : null,
  )
  const key = active ? codeOf(active) : ''
  const reader = useMemo(() => historyReader(source), [source])
  const picked = !!active && saved.some((r) => codeOf(r) === key)
  const query = useQuery({
    queryKey: ['composite', source, id, key],
    queryFn: ({ signal }) => {
      if (!active) throw Error('Choose a composite first.')
      return loadComposite(active, source, reader, signal)
    },
    enabled: !!active,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  })
  function reset() {
    select(null)
    fail('')
    notify('')
    ask('')
  }
  function pick(input: string) {
    reset()
    setText(input)
  }
  function build() {
    fail('')
    notify('')
    ask('')
    try {
      const next = recipe(text, interval, session)
      setText(next.text)
      if (codeOf(next) === key) {
        if (!query.isFetching) void query.refetch({ cancelRefetch: false })
      } else select(next)
    } catch (error) {
      select(null)
      fail(error instanceof Error ? error.message : 'Check the expression.')
    }
  }
  function save() {
    if (!active || picked || !query.data || query.isFetching || query.error) return
    if (saved.length >= maxSaved) {
      fail('Delete a saved spread before adding another.')
      return
    }
    persist((list) =>
      list.length >= maxSaved || list.some((r) => codeOf(r) === key) ? list : [active, ...list],
    )
    notify('Expression, interval and session saved.')
  }
  function restore(code: string) {
    const item = saved.find((r) => codeOf(r) === code)
    if (!item) return
    pick(item.text)
    setInterval(item.interval)
    setSession(item.session)
  }
  function remove() {
    persist((list) => list.filter((r) => codeOf(r) !== pending))
    ask('')
    notify('Removed the saved spread.')
  }
  const selected = saved.find((r) => r.text === text && r.interval === interval && r.session === session)
  const result = active && query.data && !query.error && !query.isFetching ? query.data : null
  return (
    <section
      aria-label="Composite Symbols"
      className="composite"
      data-collapsed={(result && !expanded) || undefined}
      onKeyDown={(e) => {
        if (close) e.stopPropagation()
      }}
    >
      <header className="cx-head">
        <strong>
          <ChartCandlestick size={16} />
          Composite Symbols
        </strong>
        <span>Analysis only</span>
        <div className="cx-library">
          <select
            aria-label="Saved spreads"
            value={selected ? codeOf(selected) : ''}
            disabled={!saved.length}
            onChange={(e) => restore(e.target.value)}
          >
            <option value="">Saved spreads ({saved.length})</option>
            {saved.map((r) => (
              <option key={codeOf(r)} value={codeOf(r)}>
                {summary(r)}
              </option>
            ))}
          </select>
          <button type="button" aria-label="Save spread" disabled={!result || picked} onClick={save}>
            <BookMarked size={14} />
            {picked ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            aria-label="Delete saved spread"
            disabled={!selected}
            onClick={() => {
              if (selected) ask(codeOf(selected))
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </header>
      {pending && (
        <div className="cx-confirm">
          <span>Remove {text} from saved spreads?</span>
          <button type="button" onClick={() => ask('')}>
            Cancel
          </button>
          <button type="button" onClick={remove}>
            Confirm removal
          </button>
        </div>
      )}
      {failed ? (
        <p role="alert">Storage unavailable. Spread changes last only while this panel stays open.</p>
      ) : (
        message && <p role="status">{message}</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          build()
        }}
        className="cx-entry"
      >
        <input
          aria-label="Composite expression"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck="false"
          placeholder="Example: QQQ-SPY"
          value={text}
          onChange={(e) => pick(e.target.value)}
          aria-invalid={!!invalid}
          maxLength={maxExpression + 1}
        />
        <select
          aria-label="Composite interval"
          value={interval}
          onChange={(e) => {
            const next = e.target.value as Interval
            reset()
            setInterval(next)
            if (!isIntraday(next)) setSession('regular')
          }}
        >
          {intervals.map((i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
        <select
          aria-label="Composite session"
          value={session}
          disabled={!isIntraday(interval)}
          onChange={(e) => {
            reset()
            setSession(e.target.value as Session)
          }}
        >
          <option value="regular">Regular</option>
          <option value="extended">Extended</option>
        </select>
        <button className="cx-build" type="submit" disabled={query.isFetching}>
          {result ? <RefreshCw size={14} /> : <ChartCandlestick size={14} />}
          {query.isFetching ? 'Loading…' : result ? 'Refresh' : 'Build chart'}
        </button>
        {result && (
          <button
            type="button"
            className="cx-toggle"
            aria-expanded={expanded}
            aria-label="Composite controls"
            onClick={() => {
              expand(!expanded)
              ask('')
            }}
          >
            <SlidersHorizontal size={14} />
            {expanded ? 'Done' : 'Controls'}
          </button>
        )}
      </form>
      {(invalid || query.error) && <p role="alert">{invalid || query.error?.message}</p>}
      {result ? (
        <>
          <Reading result={result} source={source} />
          <SpreadPlot key={key} result={result} classic={classic} />
        </>
      ) : query.isFetching ? (
        <div className="cx-loading" role="status">
          <span>Reading component histories in sequence…</span>
          <button type="button" onClick={reset}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="cx-start">
          <h3>Chart a spread or basket</h3>
          <p>
            Use + or − between tickers. Multiply or divide by a number to change a weight. The chart
            matches bars by time, with up to eight components. Put a hyphenated symbol in brackets, like
            [BRK-B].
          </p>
          <div>
            {[sample(symbol), 'AAPL-MSFT', '(NVDA+AMD)/2-AVGO', 'QQQ-2*IWM']
              .filter((s, i, a) => a.indexOf(s) === i)
              .map((example) => (
                <button type="button" key={example} onClick={() => pick(example)}>
                  <Plus size={14} />
                  {example}
                </button>
              ))}
          </div>
          <p>
            {source === 'demo'
              ? 'This chart uses simulated prices.'
              : 'Build chart reads individual component bars from Aries. The expression stays on this desk.'}{' '}
            {ephemeral
              ? 'Saved spreads clear when this connected page closes.'
              : 'Saved spreads stay in this browser.'}
          </p>
        </div>
      )}
    </section>
  )
}

export default function CompositeChart(props: CompositeProps) {
  const content = <Desk key={props.source} {...props} />
  return props.close ? (
    <Dialog title="Composite Symbols" owner={props.owner} close={props.close} wide>
      {content}
    </Dialog>
  ) : (
    content
  )
}
