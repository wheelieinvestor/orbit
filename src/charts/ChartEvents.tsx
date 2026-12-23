import { useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { X } from 'lucide-react'
import type { Logical } from 'lightweight-charts'
import type { Bar, Interval, Source } from '../../shared/model.ts'
import { eventKinds, type EventKind, type MarketEvent } from '../../shared/research.ts'
import { Dialog } from '../components/Core.tsx'
import { timestamp, tradingDay } from '../lib/format.ts'
import { useResearchPage } from '../research/reader.ts'
import { sampleSchedule, dayLabel } from '../research/model.ts'
import { isIntraday } from './studies.ts'
import { barDay } from './timeGuides.ts'
import {
  badge,
  eventDates,
  eventWindow,
  groupEvents,
  locateEvents,
  type EventCluster,
} from './eventDates.ts'
import type { createPlot } from './plot.ts'
import './chartEvents.css'

type Props = {
  source: Source
  symbol: string
  bars: Bar[]
  asOf?: number
  axis: boolean
  interval: Interval
  owner: Document
  plot: RefObject<ReturnType<typeof createPlot> | null>
  open: boolean
  toggle: (value: boolean) => void
  remove: () => void
  sync: () => void
}
const empty: MarketEvent[] = []
const validMonth = (month: string) => /^20\d\d-(0[1-9]|1[012])$/.test(month)
const limit = 12

export default function ChartEvents({
  source,
  symbol,
  bars,
  asOf,
  interval,
  owner,
  plot,
  open,
  toggle,
  remove,
  sync,
  axis,
}: Props) {
  const initial = (
    asOf && Number.isFinite(asOf) ? tradingDay(asOf) : barDay(bars.at(-1)!.time, isIntraday(interval))
  ).slice(0, 7)
  const [month, edit] = useState(initial)
  const [request, load] = useState(source === 'demo' ? initial : '')
  const [included, include] = useState<EventKind[]>(() => eventKinds.filter((k) => k !== 'Economy'))
  const [offset, page] = useState(0)
  const [focus, select] = useState<MarketEvent>()
  const [clusters, paint] = useState<EventCluster[]>([])
  const dates = useMemo(() => eventDates(bars, interval), [bars, interval])
  const feed = useResearchPage('calendar', [symbol], source === 'aries' && !!request, request)
  const list = useMemo(
    () =>
      source === 'demo' && request ? sampleSchedule([symbol], request) : (feed.data?.events ?? empty),
    [request, source, symbol, feed.data],
  )
  const through = asOf && Number.isFinite(asOf) ? tradingDay(asOf) : null
  const events = useMemo(
    () => locateEvents(list, symbol, request, included, dates, interval, through),
    [list, symbol, request, included, dates, interval, through],
  )
  const partial =
    !!feed.data &&
    (!!feed.data.restricted.length ||
      !!feed.data.partial.length ||
      !!feed.data.unavailable.length ||
      feed.data.omitted > 0)
  const start = Math.min(offset, Math.max(0, Math.floor((events.length - 1) / limit) * limit))
  const flagged = events.findIndex((item) => item.event === focus)
  const selected = flagged >= start && flagged < start + limit ? events[flagged] : events[start]
  const live = source === 'aries'
  function close() {
    if (!request || feed.error || feed.loading) remove()
    else toggle(false)
  }

  useLayoutEffect(() => {
    const view = plot.current
    if (!view) return
    const scale = view.chart.timeScale()
    // The chart owner can dispose the plot before this child unmounts.
    const attached = () => plot.current === view
    const update = () => {
      if (!attached()) return
      paint(groupEvents(events, (i) => scale.logicalToCoordinate(i as Logical), scale.width()))
    }
    update()
    scale.subscribeSizeChange(update)
    scale.subscribeVisibleLogicalRangeChange(update)
    return () => {
      if (!attached()) return
      scale.unsubscribeSizeChange(update)
      scale.unsubscribeVisibleLogicalRangeChange(update)
    }
  }, [events, plot])
  function jump(index: number | null) {
    const scale = plot.current?.chart.timeScale()
    const range = scale?.getVisibleLogicalRange()
    if (!range || !scale || index === null) return
    const next = eventWindow(index, bars.length, range.to - range.from)
    if (!next) return
    scale.setVisibleLogicalRange(next)
    sync()
    toggle(false)
  }
  return (
    <>
      {request && !feed.error && !feed.loading && (
        <div className="ct-events-strip" role="group" aria-label={symbol + ' calendar markers'}>
          {clusters.map(({ left, items }) => {
            const { event } = items[0]
            const label =
              event.day +
              ' · ' +
              event.title +
              (items.length > 1 ? ' and ' + (items.length - 1) + ' more' : '')
            return (
              <button
                key={event.day}
                style={{ left }}
                className="ct-event-dot"
                data-kind={event.category}
                title={label}
                aria-label={'Inspect ' + label}
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  select(event)
                  page(Math.floor(events.indexOf(items[0]) / limit) * limit)
                  toggle(true)
                }}
              >
                {badge[event.category]}
                {items.length > 1 ? '+' : ''}
              </button>
            )
          })}
          {axis && (
            <div className="ct-event-access">
              <button
                type="button"
                aria-label={'Open ' + symbol + ' calendar markers'}
                aria-haspopup="dialog"
                title={
                  request + ' · ' + events.length + ' events' + (partial ? ' · Partial coverage' : '')
                }
                onClick={() => toggle(true)}
              >
                {events.length}
                {partial ? '*' : ''}
              </button>
              <button type="button" aria-label="Hide chart events" onClick={remove}>
                <X size={13} />
              </button>
            </div>
          )}
        </div>
      )}
      {open && (
        <Dialog title={symbol + ' · Chart events'} owner={owner} close={close} wide>
          <div className="modal-body ct-events">
            <div className="ct-ev-controls">
              <label>
                Month
                <input
                  aria-label="Chart event month"
                  type="month"
                  placeholder="YYYY-MM"
                  min="2000-01"
                  max="2099-12"
                  value={month}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={!validMonth(month) || (!live && month === request) || feed.loading}
                onClick={() => {
                  if (owner.hidden) return
                  if (live && month === request) feed.refresh()
                  else load(month)
                  select(undefined)
                  page(0)
                }}
              >
                {live && month === request ? 'Refresh month' : 'Load month'}
              </button>
              <span>
                {live ? 'Aries' : 'Simulation'}
                {request ? ' · ' + request : ''}
              </span>
            </div>
            <div className="ct-ev-filters" role="group" aria-label="Chart event filters">
              {eventKinds.map((kind) => (
                <label key={kind}>
                  <input
                    type="checkbox"
                    aria-label={kind}
                    checked={included.includes(kind)}
                    onChange={(e) => {
                      include(
                        e.target.checked ? [...included, kind] : included.filter((k) => k !== kind),
                      )
                      page(0)
                      select(undefined)
                    }}
                  />
                  <b data-kind={kind}>{badge[kind]}</b> {kind}
                </label>
              ))}
            </div>
            {live && !request && (
              <p>
                Load one month for {symbol} from the MarketWatch calendar. Only entries with a matching
                loaded bar get a marker.
              </p>
            )}
            {feed.loading && <p role="status">Loading this month…</p>}
            {feed.error && <p role="alert">{feed.error}</p>}
            {feed.data && (
              <div className="ct-event-provenance">
                <span>Calendar snapshot · {timestamp(feed.data.updated / 1000)} ET</span>
                {!!feed.data.restricted.length && (
                  <span>Permission required · {feed.data.restricted.join(', ')}</span>
                )}
                {!!feed.data.unavailable.length && (
                  <span>Unavailable · {feed.data.unavailable.join(', ')}</span>
                )}
                {!!feed.data.partial.length && (
                  <span>Partial coverage · {feed.data.partial.join(', ')}</span>
                )}
                {!!feed.data.omitted && <span>{feed.data.omitted} entries omitted</span>}
              </div>
            )}
            {request &&
              !feed.loading &&
              !feed.error &&
              (selected ? (
                <div className="ct-event-main">
                  <div className="ct-event-list">
                    {events.slice(start, start + limit).map(({ event }, i) => (
                      <button
                        key={start + i}
                        type="button"
                        aria-pressed={selected.event === event}
                        onClick={() => select(event)}
                      >
                        <b data-kind={event.category}>{badge[event.category]}</b>
                        <time>{event.day.slice(5)}</time>
                        <span>{event.title}</span>
                      </button>
                    ))}
                    {events.length > limit && (
                      <div className="ct-ev-controls">
                        <button disabled={!start} onClick={() => page(start - limit)}>
                          Previous
                        </button>
                        <span>
                          {start + 1}–{Math.min(start + limit, events.length)} of {events.length}
                        </span>
                        <button
                          disabled={start + limit >= events.length}
                          onClick={() => page(start + limit)}
                        >
                          Next
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="ct-event-read" aria-live="polite">
                    <strong>
                      {selected.event.symbol ?? 'Economy'} · {selected.event.category}
                    </strong>
                    <h3>{selected.event.title}</h3>
                    <p>
                      {dayLabel(selected.event.day)}
                      {selected.event.when ? ' · ' + selected.event.when : ''}
                    </p>
                    {selected.event.detail && <p>{selected.event.detail}</p>}
                    <p>{selected.event.publisher}</p>
                    {selected.index !== null ? (
                      <button type="button" onClick={() => jump(selected.index)}>
                        Go to {interval === '1w' ? 'week' : 'bar'}
                      </button>
                    ) : (
                      <p>No matching loaded bar.</p>
                    )}
                  </div>
                </div>
              ) : (
                <p role="status">No matching entries for these filters in {request}.</p>
              ))}
            <p>
              Markers use the first loaded bar on each event date or its weekly bar. A plus groups nearby
              events. Times can change. Prices stay unadjusted by this layer.
            </p>
            <div className="ct-ev-actions">
              {!!request && (
                <button type="button" onClick={remove}>
                  Remove events
                </button>
              )}
              <button type="button" className="tw-primary" onClick={close}>
                {request && !feed.error && !feed.loading ? 'Done' : 'Close'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
