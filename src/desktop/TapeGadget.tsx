import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowDownToLine, Columns3, ExternalLink, Pause, Play } from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { streamIndex } from '../../shared/stream.ts'
import { IconButton } from '../components/Core.tsx'
import { useStored } from '../lib/store.ts'
import { time } from '../lib/format.ts'
import { statusLabels, useStream } from '../tools/marketStream.ts'
import { sampleTape } from '../tools/replay.ts'
import { demoView, readTapeFields, tapeLabels, type View } from './tapeModel.ts'
import {
  BookTable,
  SalesTable,
  TapeColumns,
  initialTable,
  type TableProps,
  type TableOptions,
} from './TapeTables.tsx'
import { useGadgetWindow } from './useGadgetWindow.tsx'

type Base = {
  symbol: string
  view: View
  symbols: readonly string[]
  onSelect: (symbol: string) => void
}
type Props = Base & { source: Source; quote?: Quote; asOf: number }
type Data = Pick<TableProps, 'tape' | 'locations' | 'now'>

function Shell({
  symbol,
  symbols,
  onSelect,
  view,
  source,
  data,
  status,
  actions,
  children,
}: Base & { source: Source; data?: Data; status: string; actions: ReactNode; children?: ReactNode }) {
  const title = tapeLabels[view]
  const [editing, edit] = useState(false)
  // Keep display preferences when React moves the table into or out of a portal.
  // Filters contain venue choices specific to this symbol and never go to disk.
  const [options, setOptions] = useState(() => initialTable(view))
  useLayoutEffect(() => setOptions(initialTable(view)), [symbol, view])
  const changeOptions = (patch: Partial<TableOptions>) => setOptions((old) => ({ ...old, ...patch }))
  const [cols, save, failed] = useStored('sidebar.columns.' + source + '.' + view, (raw) =>
    readTapeFields(view, raw),
  )
  const { popup, blocked, detach, place } = useGadgetWindow(title, symbol, () => edit(false))
  const denied = data?.tape.blocked.some(
    (f) => f === 'all' || f === (view === 'sales' ? 'prints' : 'depth'),
  )
  const props = data && { ...data, cols, options, changeOptions, setup: () => edit(true) }
  const panel = (
    <section className={'tg-shell' + (popup ? ' tg-window' : '')} aria-label={title + ' feed'}>
      <div className="tg-line tg-controls">
        {popup && <strong>{title}</strong>}
        <select
          className="tg-ticker"
          aria-label={title + ' desk symbol'}
          title="Change the linked workstation symbol"
          value={symbol}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value={symbol}>{symbol}</option>
          {symbols
            .filter((s) => s !== symbol && !streamIndex(s))
            .map((s) => (
              <option key={s}>{s}</option>
            ))}
        </select>
        {actions}
        <IconButton label={title + ' columns'} onClick={() => edit(true)}>
          <Columns3 size={14} />
        </IconButton>
        <IconButton label={(popup ? 'Dock ' : 'Detach ') + title} onClick={popup ? popup.close : detach}>
          {popup ? <ArrowDownToLine size={14} /> : <ExternalLink size={14} />}
        </IconButton>
      </div>
      <small role="status" aria-live={source === 'demo' ? 'off' : 'polite'}>
        {source === 'demo' ? 'Simulated' : 'Aries'} · {status}
      </small>
      {children}
      {blocked && <p role="alert">Popup blocked. Allow windows to detach this gadget.</p>}
      {failed && <p role="alert">Could not save the column preferences.</p>}
      {denied ? (
        <p role="alert">{title} unavailable. Check your Aries data permissions.</p>
      ) : props ? (
        view === 'sales' ? (
          <SalesTable key={symbol} {...props} />
        ) : (
          <BookTable key={symbol} view={view} {...props} />
        )
      ) : null}
      {editing && <TapeColumns view={view} cols={cols} close={() => edit(false)} save={save} />}
    </section>
  )
  return place(panel)
}

function Connected({ symbol, view, symbols, onSelect }: Base) {
  const { tape, locations, readers, status, stop, resume } = useStream(symbol, undefined, true)
  const [now, advance] = useState(Date.now)
  const active = status === 'connecting' || status === 'ready' || status === 'hidden'
  const label = tapeLabels[view]
  useEffect(() => {
    if (status !== 'ready') return
    const timer = window.setInterval(() => advance(Date.now()), 500)
    advance(Date.now())
    return () => window.clearInterval(timer)
  }, [status, symbol])
  return (
    <Shell
      source="aries"
      symbols={symbols}
      onSelect={onSelect}
      symbol={symbol}
      view={view}
      data={status === 'ready' ? { tape, locations, now: Math.max(now, Date.now()) } : undefined}
      status={statusLabels[status] + (readers > 1 ? ' · ' + readers + ' views' : '')}
      actions={
        active ? (
          <button type="button" aria-label={'Stop ' + label} onClick={stop}>
            Stop
          </button>
        ) : status !== 'expired' ? (
          <button type="button" aria-label={'Start ' + label} onClick={resume}>
            Start
          </button>
        ) : null
      }
    >
      {status === 'stopped' && (
        <p>Start to follow the selected symbol. This view shares the desk stream.</p>
      )}
    </Shell>
  )
}

function Simulation({ symbol, view, quote, asOf, symbols, onSelect }: Props) {
  const price = quote?.symbol === symbol ? quote.last : null
  const ticks = useMemo(
    () =>
      price && price > 0
        ? sampleTape(symbol, price, price < 1 ? 0.0001 : 0.01, 1, (asOf - 480) * 1000).ticks
        : [],
    [price, symbol, asOf],
  )
  const [frame, seek] = useState(180)
  const [playing, play] = useState(false)
  useLayoutEffect(() => {
    seek(180)
    play(false)
  }, [symbol])
  const running = playing && frame < ticks.length
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      if (!document.hidden) seek((f) => Math.min(ticks.length, f + 1))
    }, 250)
    return () => window.clearInterval(timer)
  }, [running, ticks.length])
  const data = useMemo(() => demoView(symbol, ticks, frame), [symbol, ticks, frame])
  const title = tapeLabels[view]
  return (
    <Shell
      symbol={symbol}
      view={view}
      source="demo"
      symbols={symbols}
      onSelect={onSelect}
      data={ticks.length ? data : undefined}
      status={
        ticks.length
          ? 'SIM · ' + time(data.now / 1000) + ' ET · ' + (running ? '4× replay' : 'Paused')
          : 'Waiting for a demo price.'
      }
      actions={
        <IconButton
          label={(running ? 'Pause ' : 'Play ') + title + ' sample'}
          disabled={!ticks.length}
          onClick={() => {
            if (frame >= ticks.length) seek(1)
            play(!running)
          }}
        >
          {running ? <Pause size={14} /> : <Play size={14} />}
        </IconButton>
      }
    >
      {ticks.length > 0 && (
        <input
          type="range"
          min={1}
          max={ticks.length}
          value={frame}
          aria-label={title + ' replay frame'}
          onChange={(e) => {
            play(false)
            seek(Number(e.target.value))
          }}
        />
      )}
    </Shell>
  )
}

export default function TapeGadget(props: Props) {
  if (streamIndex(props.symbol))
    return (
      <div className="sg-meta">
        {props.symbol} is an index. Choose a stock or ETF for {tapeLabels[props.view]}.
      </div>
    )
  if (props.source === 'demo') return <Simulation {...props} />
  if (location.protocol !== 'https:')
    return (
      <div className="sg-meta">
        The local feed provides quotes and charts. Streaming prints require a separate feed.
      </div>
    )
  return (
    <Connected
      view={props.view}
      symbol={props.symbol}
      symbols={props.symbols}
      onSelect={props.onSelect}
    />
  )
}
