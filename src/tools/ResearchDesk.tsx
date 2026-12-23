import { lazy, useState } from 'react'
import type { PaperBook } from '../broker/index.ts'
import { parseSchedule, type ResearchItem } from '../../shared/research.ts'
import { sample, useResearchFeed } from './researchFeed.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { time } from '../lib/format.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const MarketCalendar = lazy(async () => ({
  default: (await import('../research/MarketCalendar.tsx')).MarketCalendar,
}))
export function ResearchDesk(props: DiscoveryProps & { book?: PaperBook }) {
  const { source, selected, onOpen } = props
  const [calendar, showCalendar] = useState(false)
  const [search, find] = useState('')
  const [filter, select] = useState('All')
  const [file, load] = useState<ResearchItem[]>([])
  const [issue, fail] = useState('')
  const online = source === 'aries'
  const imported = source === 'demo' && file.length > 0
  const feed = useResearchFeed(source, selected, !calendar)
  const snapshot = online && !feed.isError ? feed.data : undefined
  const items = imported ? file : source === 'demo' ? sample(selected) : (snapshot?.items ?? [])
  const visible = items.filter(
    (x) =>
      (filter === 'All' || x.category === filter) &&
      (x.title + ' ' + x.publisher + ' ' + (x.symbol ?? ''))
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const events = visible
    .filter((x) => ['Economy', 'Earnings'].includes(x.category))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
  const news = visible
    .filter((x) => ['News', 'Analysts'].includes(x.category))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  const today = tradingDay(imported ? Date.now() / 1000 : props.asOf)
  const upcoming: ResearchItem[] = []
  const previous: ResearchItem[] = []
  for (const event of events) {
    const date = event.date.length === 10 ? event.date : tradingDay(Date.parse(event.date) / 1000)
    if (date >= today) upcoming.push(event)
    else previous.push(event)
  }
  function list(rows: ResearchItem[]) {
    if (online && !snapshot)
      return <p className="tw-note">{feed.isFetching ? 'Loading Aries data…' : 'No current data.'}</p>
    return rows.length ? (
      <ol className="tw-feed">
        {rows.map((x, i) => (
          <li key={i}>
            <div>
              <b>{x.category}</b> · {x.publisher} ·{' '}
              {x.date.length === 10 ? x.date : dateFormat.format(Date.parse(x.date)) + ' ET'}
            </div>
            {x.symbol && !imported && (
              <button onClick={() => onOpen(x.symbol!, 'Charts')}>{x.symbol}</button>
            )}
            <span>
              {imported && x.symbol ? x.symbol + ' · ' : ''}
              {x.title}
            </span>
          </li>
        ))}
      </ol>
    ) : (
      <p className="tw-note">No matching entries.</p>
    )
  }
  if (calendar)
    return (
      <>
        <div className="tw-nav">
          <button onClick={() => showCalendar(false)}>Back to news</button>
        </div>
        <MarketCalendar {...props} />
      </>
    )
  return (
    <div className="tw-page">
      <div className="tw-actions">
        <button className="tw-primary" onClick={() => showCalendar(true)}>
          Open calendar
        </button>
        {['All', 'News', 'Economy', 'Earnings', 'Analysts'].map((x) => (
          <button key={x} aria-pressed={x === filter} onClick={() => select(x)}>
            {x}
          </button>
        ))}
        <input
          type="search"
          aria-label="Filter research"
          placeholder="Filter by topic or symbol"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <span className="tw-badge" role="status">
          {imported
            ? 'Imported data'
            : source === 'demo'
              ? 'Simulated events · Illustrative dates'
              : snapshot
                ? selected + ' · Aries · Checked ' + time(snapshot.updated / 1000) + ' ET'
                : selected + ' · Aries'}
        </span>
      </div>
      {online && (
        <div className="tw-actions">
          <button disabled={feed.isFetching} onClick={() => void feed.refetch()}>
            {feed.isFetching ? 'Checking…' : 'Check feeds'}
          </button>
          <span>Aries · {selected} news, ratings and earnings · Global economic calendar</span>
        </div>
      )}
      {online && feed.isError && (
        <p className="tw-error" role="alert">
          Aries research is unavailable. Check your connection and retry later.
        </p>
      )}
      {!!snapshot?.restricted.length && (
        <p className="tw-error" role="status">
          Aries access required · {snapshot.restricted.join(', ')}
        </p>
      )}
      {!!snapshot?.unavailable.length && (
        <p className="tw-error" role="status">
          Unavailable feeds · {snapshot.unavailable.join(', ')}
        </p>
      )}
      {!!snapshot?.omitted && (
        <p className="tw-note">
          {snapshot.omitted} entries omitted because they were incomplete, outside the selection or over
          the display limit.
        </p>
      )}
      <div className="tw-body">
        <section className="tw-panel">
          <h3>
            Headlines &amp; analyst activity <small>{news.length} items</small>
          </h3>
          {list(news)}
        </section>
        <section className="tw-panel">
          <h3>
            Economic &amp; earnings calendar <small>{upcoming.length} today and later</small>
          </h3>
          {list(upcoming)}
          {previous.length > 0 && (
            <details>
              <summary>Previous releases ({previous.length})</summary>
              {list(previous.reverse())}
            </details>
          )}
        </section>
      </div>
      {source === 'demo' && (
        <>
          <div className="tw-actions">
            <label>
              Import research JSON
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.currentTarget.files?.[0]
                  e.currentTarget.value = ''
                  if (!f) return
                  try {
                    if (f.size > 1000000) throw Error('Choose a file up to 1 MB.')
                    load(parseSchedule(await f.text()))
                    fail('')
                    select('All')
                    find('')
                  } catch (err) {
                    fail(
                      err instanceof SyntaxError
                        ? 'Invalid JSON file.'
                        : err instanceof Error
                          ? err.message
                          : 'Unable to read file.',
                    )
                  }
                }}
              />
            </label>
            {!!file.length && <button onClick={() => load([])}>Clear file</button>}
          </div>
          {issue && (
            <div className="tw-error" role="alert">
              {issue}
            </div>
          )}
          <details className="tw-panel">
            <summary>Import format · session only</summary>
            <p className="tw-note">
              Enter dates as YYYY-MM-DD or UTC times. Use News, Analysts, Earnings or Economy. A ticker
              is optional.
            </p>
            <pre className="tw-scroll">
              {JSON.stringify(
                [{ category: 'Earnings', symbol: 'XYZ', date: '2027-01-12', title: 'After close' }],
                null,
                2,
              )}
            </pre>
          </details>
        </>
      )}
    </div>
  )
}
