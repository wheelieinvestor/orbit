import { useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, RefreshCw } from 'lucide-react'
import type { PaperBook } from '../broker/index.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { digestSize, type DigestArticle } from '../../shared/research.ts'
import { attachView } from '../components/detached.ts'
import { useGadgetRegistration } from '../desktop/gadgetWindows.ts'
import { ViewDocument } from '../components/viewDocument.ts'
import { unitPrice, signed, percent, timestamp, tone } from '../lib/format.ts'
import { digestRows, sampleStories, storyTime, symbolPage } from './model.ts'
import { useResearchPage } from './reader.ts'
import '../tools/tools.css'
import './research.css'

type Props = DiscoveryProps & {
  book: PaperBook
  clock: number
  shown?: boolean
  onDetached?: (open: boolean) => void
}
const storyId = (s: DigestArticle) => JSON.stringify([s.date, s.title, s.publisher])
export function PortfolioDigest({
  book,
  source,
  selected,
  onOpen,
  clock,
  quotes,
  shown = true,
  onDetached,
  phone,
}: Props) {
  const holdings =
    book.source === source
      ? book.positions
          .filter((p) => p.quantity > 0)
          .map((p) => p.symbol)
          .sort()
      : []
  const [offset, setOffset] = useState(0)
  const { page, pages, symbols, all } = symbolPage(holdings, digestSize, offset)
  const online = source === 'aries'
  const feed = useResearchPage('digest', symbols, online)
  const [choice, pick] = useState('')
  const [term, search] = useState('')
  const [filter, select] = useState('')
  const [order, sort] = useState<'Relevance' | 'Newest'>('Relevance')
  const [popup, setPopup] = useState<ReturnType<typeof attachView>>(null)
  const [blocked, block] = useState(false)
  const active = !!symbols.length
  useLayoutEffect(() => {
    if (!popup) return
    const sync = () => {
      popup.page.documentElement.dataset.skin = document.documentElement.dataset.skin
    }
    sync()
    popup.page.title = 'Paper portfolio digest · Orbit'
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin'] })
    window.addEventListener('pagehide', popup.close)
    window.addEventListener('aries:disconnect', popup.close)
    return () => {
      observer.disconnect()
      window.removeEventListener('pagehide', popup.close)
      window.removeEventListener('aries:disconnect', popup.close)
      popup.close()
    }
  }, [popup])
  useLayoutEffect(() => {
    if (!active) popup?.close()
  }, [popup, active])
  function detach() {
    if (popup && !popup.view.closed) {
      popup.view.focus()
      return popup
    }
    const view = attachView('width=920,height=640', () => {
      setPopup(null)
      onDetached?.(false)
    })
    block(!view)
    if (view) {
      setPopup(view)
      onDetached?.(true)
      view.view.focus()
    }
    return view
  }
  useGadgetRegistration(popup || (active && !phone) ? 'Portfolio Digest' : null, popup, detach)
  const pageKey = symbols.join(',')
  const samples = useMemo(
    () => (online || !pageKey ? [] : sampleStories(pageKey.split(','), clock)),
    [online, pageKey, clock],
  )
  const stories = online ? (feed.data?.stories ?? []) : samples
  const watching = symbols.includes(filter) ? filter : ''
  const rows = digestRows(stories, term, order, watching)
  const chosen = rows.find((r) => storyId(r) === choice) ?? rows[0]
  const related = chosen
    ? stories.filter((x) => x !== chosen && x.symbols.some((s) => chosen.symbols.includes(s)))
    : []
  function preview(news: DigestArticle, detached: boolean) {
    return (
      <article className="pd-story">
        <p>
          {storyTime(news.date)} · {news.publisher}
        </p>
        <h4>{news.title}</h4>
        {news.authors && <p>{news.authors}</p>}
        <div className="pd-quotes">
          {news.symbols.map((s) => {
            const quote = quotes.get(s)
            const q = quote?.symbol === s ? quote : undefined
            return (
              <button
                key={s}
                type="button"
                aria-label={'Open ' + s + ' chart'}
                onClick={() => {
                  if (detached) window.focus()
                  onOpen(s, 'Charts')
                }}
              >
                <b>{s}</b>
                <span>{unitPrice(q?.last)}</span>
                <span className={tone(percent(q))}>{signed(percent(q), '%')}</span>
                <small>
                  {q?.closeDate
                    ? 'Close · ' + q.closeDate
                    : q?.lastTime
                      ? timestamp(q.lastTime)
                      : 'Last trade unavailable'}
                </small>
              </button>
            )
          })}
        </div>
      </article>
    )
  }
  function pane(detached: boolean) {
    return (
      <div className={'tw pd-root' + (detached ? ' pd-window' : '')}>
        <div className="tw-page">
          <div className="tw-actions">
            <strong>Portfolio Digest</strong>
            <span className="pd-count">
              {all.length} paper {all.length === 1 ? 'position' : 'positions'}
            </span>
            {active && online && (
              <button disabled={feed.loading} onClick={feed.refresh}>
                <RefreshCw size={12} /> Refresh
              </button>
            )}
            {active && !phone && !detached && (
              <button type="button" onClick={detach}>
                <ExternalLink size={12} /> {popup ? 'Show digest window' : 'Detach digest'}
              </button>
            )}
            {detached && (
              <>
                <button onClick={() => window.focus()}>Show desk</button>
                <button onClick={() => popup?.close()}>Close digest</button>
              </>
            )}
            <span className="tw-badge">
              {online
                ? 'Aries' + (feed.data ? ' · Checked ' + timestamp(feed.data.updated / 1000) : '')
                : 'Simulated news · ' + timestamp(clock)}
            </span>
          </div>
          {!active ? (
            <section className="pd-empty">
              <h3>No open paper positions</h3>
              <p>
                This feed follows stocks and ETFs held in the paper account. It never reads a connected
                portfolio.
              </p>
              <button onClick={() => onOpen(selected, 'Charts')}>Open {selected} chart</button>
            </section>
          ) : (
            <>
              <div className="tw-actions pd-controls">
                {pages > 1 && (
                  <label>
                    Group
                    <select
                      aria-label="Digest symbol group"
                      value={page}
                      onChange={(e) => {
                        setOffset(+e.target.value)
                        select('')
                        pick('')
                      }}
                    >
                      {Array.from({ length: pages }, (_, i) => (
                        <option key={i} value={i}>
                          {i * digestSize + 1}–{Math.min((i + 1) * digestSize, all.length)} of{' '}
                          {all.length}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <select
                  aria-label="Filter digest symbol"
                  value={watching}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">All symbols</option>
                  {symbols.map((symbol) => (
                    <option key={symbol}>{symbol}</option>
                  ))}
                </select>
                <label>
                  Show
                  <select
                    aria-label="Sort digest"
                    value={order}
                    onChange={(e) => sort(e.target.value === 'Newest' ? 'Newest' : 'Relevance')}
                  >
                    <option>Relevance</option>
                    <option>Newest</option>
                  </select>
                </label>
                <input
                  type="search"
                  aria-label="Search portfolio news"
                  placeholder="Search headlines or authors"
                  value={term}
                  onChange={(e) => search(e.target.value)}
                />
                {(watching || term) && (
                  <button
                    onClick={() => {
                      select('')
                      search('')
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              {blocked && (
                <p role="status" className="tw-note">
                  Pop-up blocked. The complete digest remains available here.
                </p>
              )}
              {feed.loading && (
                <p role="status" className="tw-note">
                  Checking headlines…
                </p>
              )}
              {feed.error && (
                <p role="alert" className="tw-error">
                  {feed.error}
                </p>
              )}
              {!!feed.data?.omitted && (
                <p role="status" className="tw-note">
                  {feed.data.omitted} incomplete or excess headlines omitted.
                </p>
              )}
              <div className="pd-layout">
                <section className="tw-panel">
                  <h3>
                    Headlines <small>{rows.length} of up to 20</small>
                  </h3>
                  <div className="pd-list">
                    {rows.map((row) => (
                      <button
                        className="pd-row"
                        type="button"
                        key={storyId(row)}
                        aria-pressed={chosen === row}
                        onClick={(e) => {
                          pick(storyId(row))
                          const parent = e.currentTarget.closest('.pd-layout')
                          if (e.detail && parent && parent.clientWidth <= 610) {
                            parent.ownerDocument.defaultView?.requestAnimationFrame(() =>
                              parent.querySelector('.pd-details')?.scrollIntoView({ block: 'start' }),
                            )
                          }
                        }}
                      >
                        <span>
                          <b>{row.symbols.join(' · ')}</b>
                          <time dateTime={row.date}>{storyTime(row.date)}</time>
                        </span>
                        {row.title}
                        <small>{row.publisher}</small>
                      </button>
                    ))}
                    {!chosen && !feed.loading && !feed.error && (
                      <p className="tw-note">
                        {stories.length
                          ? 'No matches. Adjust your filters.'
                          : 'No headlines returned for this group.'}
                      </p>
                    )}
                  </div>
                </section>
                <section className="tw-panel pd-details">
                  <h3>Story details</h3>
                  {chosen ? (
                    <>
                      {preview(chosen, detached)}
                      <h3>
                        Related headlines <small>{Math.min(5, related.length)}</small>
                      </h3>
                      {related.slice(0, 5).map((r) => (
                        <details key={storyId(r)}>
                          <summary>{r.title}</summary>
                          {preview(r, detached)}
                        </details>
                      ))}
                      {!related.length && (
                        <p className="tw-note">No other headlines for these symbols.</p>
                      )}
                    </>
                  ) : (
                    <p className="tw-note">Choose a headline to see related paper positions.</p>
                  )}
                </section>
              </div>
              <p className="tw-note">
                Relevance favors stories matching more symbols in this group. Each quote shows its own
                timestamp. Only headlines and attribution are displayed.
              </p>
            </>
          )}
        </div>
      </div>
    )
  }
  return (
    <>
      {shown && pane(false)}
      {popup &&
        active &&
        createPortal(
          <ViewDocument.Provider value={popup.page}>{pane(true)}</ViewDocument.Provider>,
          popup.page.body,
        )}
    </>
  )
}
