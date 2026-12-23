import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, RefreshCw } from 'lucide-react'
import {
  calendarSize,
  eventKinds,
  shiftDate,
  type MarketEvent,
  type EventKind,
} from '../../shared/research.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { isSymbol } from '../../shared/symbols.ts'
import type { PaperBook } from '../broker/index.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { timestamp } from '../lib/format.ts'
import { downloadEvent, reminderChoices } from './calendarFile.ts'
import {
  calendarModes,
  dayLabel,
  monthLabel,
  move,
  sampleSchedule,
  symbolPage,
  validDay,
  visibleDays,
  type CalendarMode,
} from './model.ts'
import { useResearchPage } from './reader.ts'
import './research.css'

const display: Record<EventKind, string> = {
  Earnings: 'Earnings',
  Economy: 'Economy',
  Dividends: 'Ex-dividends',
  Splits: 'Splits',
  Calls: 'Calls',
}
const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const identity = (e: MarketEvent) =>
  JSON.stringify([e.day, e.symbol, e.title, e.when, e.detail, e.publisher, e.category, e.instant])
function matches(e: MarketEvent, pattern: string) {
  return [e.category, e.title, e.symbol, e.detail, e.when, e.publisher]
    .join(' ')
    .toLowerCase()
    .includes(pattern)
}
function dateNote(e: MarketEvent, today: string, clock: number) {
  if (e.instant) return e.instant < clock ? 'Earlier' : 'Upcoming'
  return e.day < today ? 'Earlier date' : e.day === today ? 'Today' : 'Upcoming date'
}
function showSection(control: HTMLButtonElement, selector: string, force = false) {
  const page = control.closest('.rc-calendar')
  if (page && (force || page.clientWidth <= 610 || page.clientHeight < 380)) {
    requestAnimationFrame(() => page.querySelector(selector)?.scrollIntoView({ block: 'start' }))
  }
}
function SaveEvent({
  event,
  source,
  open,
}: {
  event: MarketEvent
  source: DiscoveryProps['source']
  open: DiscoveryProps['onOpen']
}) {
  const [choices] = useState(() => reminderChoices(event, Date.now()))
  const [reminder, select] = useState('')
  const [issue, tell] = useState(false)
  return (
    <>
      {choices.length > 0 && (
        <label className="rc-reminder">
          Reminder
          <select
            aria-label="Calendar file reminder"
            value={reminder}
            onChange={(e) => {
              select(e.target.value)
              tell(false)
            }}
          >
            <option value="">None</option>
            {choices.map((c) => (
              <option key={c.at} value={c.at}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div>
        {event.symbol && (
          <button type="button" className="tw-primary" onClick={() => open(event.symbol!, 'Charts')}>
            Open {event.symbol} chart
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            try {
              if (source !== 'public')
                downloadEvent(event, source, reminder ? Number(reminder) : undefined)
              tell(false)
            } catch {
              tell(true)
            }
          }}
        >
          <Download size={13} /> Save event (.ics)
        </button>
      </div>
      {issue && (
        <p role="alert">
          Could not save this event. Check that the selected reminder is still in the future.
        </p>
      )}
      <p className="rc-meta">
        {event.instant ? 'Exports at the displayed time.' : 'Exports as an all-day entry.'}{' '}
        {reminder ? 'Your calendar app controls reminders. Check the alert after import. ' : ''}Dates can
        change.
      </p>
    </>
  )
}
export function MarketCalendar({
  source,
  onOpen,
  asOf,
  selected,
  lists,
  book,
}: DiscoveryProps & { book?: PaperBook }) {
  const today = tradingDay(asOf)
  const [date, chooseDate] = useState(today)
  const [mode, view] = useState<CalendarMode>('Month')
  const [scope, chooseScope] = useState('linked')
  const [input, type] = useState('')
  const [ticker, pin] = useState('')
  const [offset, pageTo] = useState(0)
  const [search, find] = useState('')
  const [hidden, toggle] = useState<EventKind[]>([])
  const [picked, pick] = useState('')
  const list = lists.find((l) => 'list:' + l.name === scope)
  const held =
    book?.source === source ? book.positions.filter((p) => p.quantity > 0).map((p) => p.symbol) : []
  const base =
    scope === 'linked'
      ? [selected]
      : scope === 'positions'
        ? held
        : scope === 'ticker'
          ? [ticker]
          : (list?.symbols ?? [])
  const { all, symbols, page, pages } = symbolPage(base, calendarSize, offset)
  const month = date.slice(0, 7)
  const online = source === 'aries'
  const feed = useResearchPage('calendar', symbols, online, month)
  const selection = symbols.join(',')
  const demo = useMemo(
    () => (!online && selection ? sampleSchedule(selection.split(','), month) : []),
    [online, selection, month],
  )
  const items = online ? (feed.data?.events ?? []) : demo
  const pattern = search.trim().toLowerCase()
  const days = visibleDays(date, mode)
  const shown = items.filter((e) => !hidden.includes(e.category) && matches(e, pattern))
  const agenda = shown.filter((e) =>
    mode === 'List' ? e.day.startsWith(month) : mode === 'Week' ? days.includes(e.day) : e.day === date,
  )
  const chosen = agenda.find((e) => identity(e) === picked) ?? agenda[0]
  const stepName = mode === 'List' ? 'month' : mode.toLowerCase()
  const before = move(date, mode, -1),
    after = move(date, mode, 1)
  const validInput = isSymbol(input)
  const range =
    mode === 'Day'
      ? dayLabel(date)
      : mode === 'Week'
        ? dayLabel(days[0]) + ' – ' + dayLabel(days[6])
        : monthLabel(date)
  const byDay = new Map<string, MarketEvent[]>()
  for (const e of shown) {
    const arr = byDay.get(e.day) ?? []
    arr.push(e)
    byDay.set(e.day, arr)
  }
  const empty = !all.length
  function go(day: string) {
    if (validDay(day)) {
      chooseDate(day)
      pick('')
    }
  }
  function setScope(value: string) {
    chooseScope(value)
    pageTo(0)
    pick('')
  }
  function reset() {
    setScope('linked')
    type('')
    pin('')
    find('')
    toggle([])
    go(today)
    view('Month')
  }
  const counts = (category: EventKind) =>
    items.filter((e) => e.category === category && e.day.startsWith(month)).length
  return (
    <div className="tw-page rc-calendar">
      <header className="tw-actions rc-title">
        <strong>Market calendar</strong>
        <select aria-label="Calendar symbols" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="linked">Linked · {selected}</option>
          {ticker && <option value="ticker">Pinned · {ticker}</option>}
          {book && <option value="positions">Paper positions ({held.length})</option>}
          {lists.map((l) => (
            <option key={l.name} value={'list:' + l.name}>
              List · {l.name} ({l.symbols.length})
            </option>
          ))}
          {!list && scope.startsWith('list:') && <option value={scope}>Watchlist unavailable</option>}
        </select>
        {pages > 1 && (
          <select
            aria-label="Calendar symbol group"
            value={page}
            onChange={(e) => pageTo(+e.target.value)}
          >
            {Array.from({ length: pages }, (_, i) => (
              <option key={i} value={i}>
                {i * calendarSize + 1}–{Math.min((i + 1) * calendarSize, all.length)} of {all.length}
              </option>
            ))}
          </select>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (validInput) {
              pin(input)
              setScope('ticker')
            }
          }}
        >
          <input
            aria-label="Calendar ticker"
            spellCheck={false}
            autoComplete="off"
            placeholder="Ticker"
            value={input}
            maxLength={15}
            onChange={(e) => type(e.target.value.trim().toUpperCase())}
          />
          <button type="submit" disabled={!validInput}>
            Pin
          </button>
        </form>
        <input
          type="search"
          aria-label="Filter events"
          placeholder="Filter events"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {online && (
          <button type="button" disabled={empty || feed.loading} onClick={feed.refresh}>
            <RefreshCw size={12} /> Refresh
          </button>
        )}
        <span className="tw-badge">
          {online
            ? 'Aries' + (feed.data ? ' · Checked ' + timestamp(feed.data.updated / 1000) : '')
            : 'Simulated events · Illustrative dates'}
        </span>
      </header>
      <div className="tw-actions rc-period">
        <div>
          <button type="button" onClick={() => go(today)}>
            Today
          </button>
          <button
            type="button"
            aria-label={'Previous ' + stepName}
            disabled={!validDay(before)}
            onClick={() => go(before)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label={'Next ' + stepName}
            disabled={!validDay(after)}
            onClick={() => go(after)}
          >
            <ChevronRight size={16} />
          </button>
          <strong aria-live="polite">{range}</strong>
        </div>
        <input
          type="date"
          min="2000-01-01"
          max="2099-12-31"
          value={date}
          aria-label="Calendar date"
          onChange={(e) => go(e.target.value)}
        />
        <div role="group" aria-label="Calendar view">
          {calendarModes.map((v) => (
            <button
              type="button"
              key={v}
              aria-pressed={mode === v}
              onClick={() => {
                view(v)
                pick('')
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className="tw-actions rc-types" role="group" aria-label="Event filters">
        {eventKinds.map((k) => (
          <button
            type="button"
            key={k}
            aria-label={'Show ' + display[k]}
            aria-pressed={!hidden.includes(k)}
            onClick={() => toggle((h) => (h.includes(k) ? h.filter((v) => v !== k) : [...h, k]))}
          >
            <i className={'rc-tag rc-' + k} aria-hidden="true" />
            {display[k]} <b>{counts(k)}</b>
          </button>
        ))}
        <button type="button" onClick={reset}>
          Reset
        </button>
      </div>
      {empty && (
        <p className="tw-note" role="status">
          {scope === 'positions'
            ? 'No open paper stock or ETF positions.'
            : 'There are no available symbols in this list.'}{' '}
          Select another group to see calendar entries.
        </p>
      )}
      {feed.loading && (
        <p className="tw-note" role="status">
          Checking the selected month…
        </p>
      )}
      {feed.error && (
        <p className="tw-error" role="alert">
          {feed.error}
        </p>
      )}
      {!!feed.data?.restricted.length && (
        <p className="tw-error" role="status">
          Additional permissions required · {feed.data.restricted.join(', ')}
        </p>
      )}
      {!!feed.data?.unavailable.length && (
        <p className="tw-error" role="status">
          Unavailable feeds · {feed.data.unavailable.join(', ')}
        </p>
      )}
      {!!feed.data?.partial.length && (
        <p className="tw-error" role="status">
          Partial coverage · {feed.data.partial.join(', ')}
        </p>
      )}
      {!!feed.data?.omitted && (
        <p className="tw-note">
          {feed.data.omitted} incomplete, out-of-window or excess entries omitted.
        </p>
      )}
      {(mode === 'Month' || mode === 'Week') && (
        <div
          className={'rc-grid ' + (mode === 'Week' ? 'rc-week' : '')}
          role="group"
          aria-label={'Calendar days · ' + range}
        >
          {labels.map((d) => (
            <span className="rc-heading" key={d}>
              {d}
            </span>
          ))}
          {days.map((d) => {
            const events = byDay.get(d) ?? []
            const categories = eventKinds.filter((k) => events.some((e) => e.category === k))
            const summary = events.map((e) => (e.symbol ? e.symbol + ' · ' : '') + e.title)
            return (
              <button
                key={d}
                type="button"
                aria-label={d + ' · ' + events.length + ' ' + (events.length === 1 ? 'event' : 'events')}
                title={summary.slice(0, 4).join('\n') || dayLabel(d)}
                disabled={!validDay(d)}
                aria-current={today === d ? 'date' : undefined}
                aria-pressed={d === date}
                className={'rc-day' + (!d.startsWith(month) ? ' rc-other' : '')}
                tabIndex={d === date ? 0 : -1}
                onClick={(e) => {
                  go(d)
                  if (e.detail) showSection(e.currentTarget, '.rc-bottom')
                }}
                onKeyDown={(e) => {
                  const step = (
                    { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>
                  )[e.key]
                  if (!step) return
                  e.preventDefault()
                  const next = shiftDate(d, step)
                  if (!validDay(next)) return
                  const parent = e.currentTarget.closest('.rc-grid')
                  go(next)
                  requestAnimationFrame(() =>
                    parent?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus(),
                  )
                }}
              >
                <span className="rc-num">
                  <b>{+d.slice(-2)}</b>
                  {!!events.length && <small>{events.length}</small>}
                </span>
                <span className="rc-kinds">
                  {categories.map((k) => (
                    <i className={'rc-tag rc-' + k} key={k} />
                  ))}
                </span>
                {!!events.length && <span className="rc-preview">{summary[0]}</span>}
              </button>
            )
          })}
        </div>
      )}
      <div className="rc-bottom">
        <section className="tw-panel">
          <h3>
            {mode === 'List'
              ? monthLabel(date)
              : mode === 'Week'
                ? 'Week of ' + dayLabel(days[0])
                : dayLabel(date)}{' '}
            <small>{agenda.length} events</small>
            {(mode === 'Month' || mode === 'Week') && (
              <button
                className="rc-return"
                type="button"
                onClick={(e) => showSection(e.currentTarget, '.rc-period', true)}
              >
                Back to dates
              </button>
            )}
          </h3>
          {!agenda.length && !empty && !feed.error && !feed.loading && (
            <p className="tw-note">
              {!items.length && online
                ? 'No entries were returned for this month.'
                : !items.length
                  ? 'This month has no sample events. Choose Today to return to the demo.'
                  : !shown.length
                    ? 'No matching events. Reset the filters to try again.'
                    : 'No events for this date. Choose a marked day or List.'}
            </p>
          )}
          <div className="rc-items">
            {agenda.map((event) => (
              <button
                type="button"
                className="rc-event"
                key={identity(event)}
                aria-pressed={event === chosen}
                onClick={(e) => {
                  pick(identity(event))
                  if (e.detail) showSection(e.currentTarget, '.rc-detail')
                  if (mode === 'List' || mode === 'Week') chooseDate(event.day)
                }}
              >
                <span>
                  <i className={'rc-tag rc-' + event.category} />
                  {event.symbol ?? display[event.category]}
                </span>
                <span>{event.title}</span>
                <small>
                  {(mode === 'Week' || mode === 'List') && event.day.slice(5) + ' · '}
                  {event.when ?? 'Date only'}
                </small>
              </button>
            ))}
          </div>
        </section>
        <section className="tw-panel rc-detail" aria-label="Event details">
          <h3>
            Event details <small>{chosen && dateNote(chosen, today, asOf)}</small>
          </h3>
          {chosen ? (
            <div>
              <small>
                {chosen.symbol && chosen.symbol + ' · '}
                {display[chosen.category]} · {chosen.publisher}
              </small>
              <h4>{chosen.title}</h4>
              <p>
                {dayLabel(chosen.day)} · {chosen.when ?? 'Time unconfirmed'}
              </p>
              {chosen.detail && <p>{chosen.detail}</p>}
              <SaveEvent key={identity(chosen)} event={chosen} open={onOpen} source={source} />
            </div>
          ) : (
            <p className="tw-note">Select an event to inspect it or save it to your calendar.</p>
          )}
        </section>
      </div>
      <p className="tw-note">
        The event counts cover the selected month. Economic releases are global. All dates follow the
        provider’s calendar. Clock times display their reported zone when known.
      </p>
    </div>
  )
}
