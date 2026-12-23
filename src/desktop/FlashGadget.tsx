import { useMemo, useState } from 'react'
import { ArrowDownToLine, ExternalLink, Ellipsis, SlidersHorizontal } from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { streamIndex } from '../../shared/stream.ts'
import { IconButton } from '../components/Core.tsx'
import { time, tone } from '../lib/format.ts'
import { useStored, type Workspace, type Watchlist } from '../lib/store.ts'
import { useStream, statusLabels } from '../tools/marketStream.ts'
import { sampleTape } from '../tools/replay.ts'
import { sample, useResearchFeed } from '../tools/researchFeed.ts'
import {
  categories,
  defaults,
  largePrints,
  mergeFlashes,
  moves,
  quoteFlash,
  ratios,
  readFilters,
  sizes,
} from './flash.ts'
import type { SidebarDesk } from './sidebarDesk.ts'
import { demoView } from './tapeModel.ts'
import { useGadgetWindow } from './useGadgetWindow.tsx'
import './flash.css'

type Props = {
  source: Source
  w: Workspace
  list: Watchlist
  desk: SidebarDesk
  quotes: Map<string, Quote>
}
const title = 'Market events'
const choices = [
  ['move', 'Day move (%)', moves],
  ['ratio', 'Size ratio (×)', ratios],
  ['shares', 'Print shares', sizes],
] as const

export default function FlashGadget({ source, w, list, desk, quotes }: Props) {
  const [scope, choose] = useState('active')
  const [filter, save, failed] = useStored('events.filter.' + source, readFilters)
  const [editing, edit] = useState(false)
  const [report, request] = useState('')
  const demo = source === 'demo'
  const symbol = w.symbol
  const clock = desk.asOf
  const single = scope === 'linked'
  const focus = scope === 'active' ? list : w.watchlists.find((l) => 'list:' + l.name === scope)
  const visible = single ? [symbol] : [...new Set(focus?.symbols ?? [])]
  const heading = single ? symbol : (focus?.name ?? 'List unavailable')
  const { popup, blocked, detach, place } = useGadgetWindow(title, heading)
  const canPrint =
    source !== 'public' && single && filter.kinds.includes('Large print') && !streamIndex(symbol)
  const canRead =
    source !== 'public' && single && filter.kinds.includes('Analysts') && !streamIndex(symbol)
  const feed = useStream(canPrint && !demo ? symbol : null, undefined, true)
  const reading = ['ready', 'connecting', 'hidden'].includes(feed.status)
  const research = useResearchFeed(source, symbol, false)
  const summaries = demo
    ? sample(symbol)
    : report === symbol && research.data?.symbol === symbol && !research.isError
      ? research.data.items
      : []
  const analyst = summaries.filter((i) => i.category === 'Analysts' && i.symbol === symbol).slice(0, 4)
  const price = quotes.get(symbol)?.last
  const simulated = useMemo(() => {
    if (!demo || !canPrint || !price || price <= 0) return []
    const { ticks } = sampleTape(symbol, price, price < 1 ? 0.0001 : 0.01, 1, (clock - 480) * 1000)
    return demoView(symbol, ticks, ticks.length).tape.prints
  }, [demo, symbol, price, canPrint, clock])
  const denied = feed.tape.blocked.some((k) => k === 'all' || k === 'prints')
  const prints =
    canPrint && !denied ? largePrints(symbol, demo ? simulated : feed.tape.prints, clock, filter) : []
  const events = mergeFlashes(
    visible.flatMap((s) => quoteFlash(s, quotes.get(s), clock, filter)),
    prints,
  )
  const covered = visible.filter((s) => {
    const q = quotes.get(s)
    return !!q && q.symbol === s && !q.closeDate
  }).length
  const home = popup?.view
  function focusDesk() {
    if (home && !home.closed) window.focus()
  }
  return place(
    <section
      className={'tg-shell mf-feed' + (popup ? ' tg-window' : '')}
      aria-label="Market events feed"
    >
      {popup && <strong>Market events</strong>}
      <div className="tg-line mf-controls">
        <select
          aria-label="Market events source"
          value={scope}
          onChange={(e) => {
            feed.stop()
            request('')
            choose(e.target.value)
          }}
        >
          <option value="active">Active · {list.name}</option>
          <option value="linked">Linked · {symbol}</option>
          {!focus && !single && (
            <option value={scope} disabled>
              Missing list
            </option>
          )}
          {w.watchlists.map((l) => (
            <option key={l.name} value={'list:' + l.name}>
              {l.name}
            </option>
          ))}
        </select>
        <IconButton label="Market event filters" aria-expanded={editing} onClick={() => edit((v) => !v)}>
          <SlidersHorizontal size={14} />
        </IconButton>
        <IconButton label={(popup ? 'Dock ' : 'Detach ') + title} onClick={popup ? popup.close : detach}>
          {popup ? <ArrowDownToLine size={14} /> : <ExternalLink size={14} />}
        </IconButton>
      </div>
      <small>
        {demo ? 'Simulated' : source === 'public' ? 'Public' : 'Aries'} · {covered}/{visible.length}{' '}
        snapshots · ET
      </small>
      {editing && (
        <div className="mf-settings">
          <strong>Categories</strong>
          {categories.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={filter.kinds.includes(k)}
                onChange={(e) => {
                  if (k === 'Large print' && !e.target.checked) feed.stop()
                  if (k === 'Analysts' && !e.target.checked) request('')
                  save({
                    ...filter,
                    kinds: e.target.checked ? [...filter.kinds, k] : filter.kinds.filter((t) => t !== k),
                  })
                }}
              />
              {k}
            </label>
          ))}
          {choices.map(([field, label, values]) => (
            <label key={field}>
              {label}
              <select
                aria-label={label}
                value={filter[field]}
                onChange={(e) => save({ ...filter, [field]: Number(e.target.value) })}
              >
                {values.map((v) => (
                  <option key={v} value={v}>
                    {v.toLocaleString('en-US')}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div className="tg-line">
            <button type="button" onClick={() => save(defaults)}>
              Defaults
            </button>
            <button type="button" onClick={() => edit(false)}>
              Done
            </button>
          </div>
          <p>
            Observations use trades up to 90 seconds old and bid/ask sizes up to 15 seconds old. Print
            sizes are observed trades. Trade direction is unknown.
          </p>
        </div>
      )}
      {blocked && <p role="alert">Popup blocked. Allow popups for a separate window.</p>}
      {failed && <p role="alert">Could not save category settings.</p>}
      {source === 'public' && (
        <small>Quote observations only. Prints and analyst reports are unavailable.</small>
      )}
      {source !== 'public' &&
        !single &&
        (filter.kinds.includes('Large print') || filter.kinds.includes('Analysts')) && (
          <small>Choose Linked for prints and analysts.</small>
        )}
      {single && streamIndex(symbol) && (
        <small>Only quote observations are available for this index.</small>
      )}
      {canPrint && (
        <>
          <div className="tg-line">
            {!demo && feed.status !== 'expired' && (
              <button type="button" onClick={reading ? feed.stop : feed.resume}>
                {reading ? 'Stop prints' : 'Start prints'}
              </button>
            )}
            <small>≥ {filter.shares.toLocaleString('en-US')} shares · 15 min</small>
          </div>
          <small role="status">
            {demo
              ? 'Simulated tape · max 180 shares'
              : denied
                ? 'Print feed unavailable'
                : statusLabels[feed.status]}
          </small>
        </>
      )}
      {canRead && (
        <div className="mf-analysts">
          {!demo && (
            <button
              type="button"
              disabled={research.isFetching}
              onClick={() => {
                request(symbol)
                void research.refetch({ cancelRefetch: false })
              }}
            >
              {research.isFetching ? 'Loading…' : 'Load analyst summary'}
            </button>
          )}
          {analyst.map((r, i) => (
            <p key={i}>
              <b>
                {r.date.slice(0, 10)} · {r.publisher}
              </b>{' '}
              {r.title}
            </p>
          ))}
          {!demo && report === symbol && !analyst.length && !research.isFetching && (
            <small role="status">
              {research.isError
                ? 'Summary unavailable.'
                : research.data?.restricted.includes('Analysts')
                  ? 'Analyst access required.'
                  : 'No analyst summary available.'}
            </small>
          )}
        </div>
      )}
      <div className="mf-rows" aria-label="Observations">
        {!events.length && (
          <p>
            {!visible.length
              ? 'Choose a populated list.'
              : !filter.kinds.length
                ? 'Select an event category.'
                : 'No recent quotes or prints meet these filters.'}
          </p>
        )}
        {events.map((e) => (
          <div key={e.id} className="mf-entry">
            <button
              className="mf-event"
              type="button"
              title={'Open ' + e.symbol + ' in All Products'}
              onClick={() => {
                focusDesk()
                desk.trade(e.symbol)
              }}
              onContextMenu={(ev) => {
                ev.preventDefault()
                focusDesk()
                desk.actions(e.symbol)
              }}
            >
              <span>
                <b>{e.symbol}</b> {e.kind} <time>{time(e.at)}</time>
              </span>
              <span className={tone(e.direction)}>{e.detail}</span>
            </button>
            <IconButton
              label={e.symbol + ' ' + e.kind + ' actions'}
              onClick={() => {
                focusDesk()
                desk.actions(e.symbol)
              }}
            >
              <Ellipsis size={13} />
            </IconButton>
          </div>
        ))}
      </div>
    </section>,
  )
}
