import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react'
import { digestSize } from '../../shared/research.ts'
import { Dialog, IconButton } from '../components/Core.tsx'
import type { SidebarDesk } from '../desktop/sidebarDesk.ts'
import { useStored, type Workspace } from '../lib/store.ts'
import { sample, useResearchFeed } from '../tools/researchFeed.ts'
import { sampleStories, storyTime, symbolPage } from './model.ts'
import { useResearchPage } from './reader.ts'
import {
  baseNews,
  filterNews,
  linkedNews,
  maxSearches,
  newsScopes,
  readTerm,
  savedNews,
  topics,
  type NewsQuery,
  type NewsTopic,
} from './deskNews.ts'
import './newsGadget.css'

function Pages({
  i,
  size,
  total,
  unit,
  go,
}: {
  i: number
  size: number
  total: number
  unit: 'news symbols' | 'headlines'
  go: (i: number) => void
}) {
  return (
    <div className="sn-pages">
      <IconButton label={'Previous ' + unit} disabled={!i} onClick={() => go(i - 1)}>
        <ChevronLeft size={14} />
      </IconButton>
      <span>
        {1 + i * size}–{Math.min(total, (i + 1) * size)} of {total}{' '}
        {unit === 'news symbols' ? 'symbols' : ''}
      </span>
      <IconButton label={'Next ' + unit} disabled={(i + 1) * size >= total} onClick={() => go(i + 1)}>
        <ChevronRight size={14} />
      </IconButton>
    </div>
  )
}
export default function NewsGadget({
  w,
  desk,
  onSelect,
}: {
  w: Workspace
  desk: SidebarDesk
  onSelect: (s: string) => void
}) {
  const { book, asOf } = desk
  const source = book.source
  const simulated = source === 'demo'
  const panel = useRef<HTMLDivElement>(null)
  const [showing, show] = useState(false)
  const [stable, settle] = useState('')
  const [saved, save, failed] = useStored('news-filters.' + source, savedNews)
  const [query, set] = useState<NewsQuery>(baseNews)
  const [name, edit] = useState<string | null>(null)
  const [offset, choosePage] = useState(0)
  const [pageNo, turn] = useState(0)
  const [removed, remove] = useState('')
  const [selected, select] = useState('')
  const scopes = newsScopes(
    w.symbol,
    w.watchlists,
    book.positions.filter((p) => p.quantity > 0).map((p) => p.symbol),
  )
  const scope = scopes.find((s) => s.id === query.scope)
  const single = scope?.id === 'current'
  const { page, symbols, all } = symbolPage(scope?.symbols ?? [], digestSize, offset)
  useEffect(() => {
    if (simulated || !panel.current) return
    if (typeof IntersectionObserver === 'undefined') {
      show(true)
      return
    }
    const observer = new IntersectionObserver((entries) => show(entries.some((e) => e.isIntersecting)))
    observer.observe(panel.current)
    return () => observer.disconnect()
  }, [simulated])
  useEffect(() => {
    if (!showing || !single) return
    const t = setTimeout(() => settle(w.symbol), 750)
    return () => clearTimeout(t)
  }, [showing, single, w.symbol])
  const ready = single && showing && stable === w.symbol
  const current = useResearchFeed(source, w.symbol, ready)
  const data = ready && !current.isError ? current.data : undefined
  const digest = useResearchPage('digest', symbols, !simulated && !single && showing)
  const stories = single
    ? linkedNews(simulated ? sample(w.symbol) : (data?.items ?? []), w.symbol)
    : simulated
      ? sampleStories(symbols, asOf)
      : (digest.data?.stories ?? [])
  const matches = filterNews(stories, query)
  const index = Math.max(0, Math.min(pageNo, Math.ceil(matches.length / 8) - 1))
  const loading = !simulated && (single ? !ready || current.isFetching : digest.loading)
  const issue = !scope
    ? 'That saved watchlist is unavailable. Choose another source.'
    : !symbols.length
      ? 'No symbols in this selection.'
      : !simulated && (single ? current.isError : digest.error)
        ? 'News unavailable for this selection.'
        : data?.restricted.includes('News')
          ? 'News permission required.'
          : data?.unavailable.includes('News')
            ? 'Headline feed unavailable.'
            : ''
  const skipped = (single ? data : digest.data)?.omitted ?? 0
  function change(patch: Partial<NewsQuery>) {
    set({ ...query, ...patch })
    if (patch.scope !== undefined) choosePage(0)
    turn(0)
    select('')
  }
  const clean = readTerm(name, 32)
  const spare = !!clean && !saved.some((item) => item.name.toLowerCase() === clean.toLowerCase())
  return (
    <div ref={panel} className="sg-news">
      <div className="sn-filters">
        <div>
          <select
            aria-label="News source"
            value={query.scope}
            onChange={(e) => change({ scope: e.target.value })}
          >
            {!scope && <option value={query.scope}>Missing list</option>}
            {scopes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          {!simulated && (
            <IconButton
              label="Refresh news"
              disabled={loading || !showing || !symbols.length}
              onClick={() => {
                if (single && ready) void current.refetch()
                else if (!single) digest.refresh()
              }}
            >
              <RefreshCw size={13} />
            </IconButton>
          )}
        </div>
        <div>
          <input
            type="search"
            aria-label="Search headlines and sources"
            placeholder="Find headlines"
            autoComplete="off"
            maxLength={64}
            value={query.words}
            onChange={(e) => change({ words: e.target.value.replace(/[\p{Cc}\p{Cf}]/gu, ' ') })}
          />
          <IconButton
            label={query.oldest ? 'Show newest news first' : 'Show oldest news first'}
            onClick={() => change({ oldest: !query.oldest })}
          >
            {query.oldest ? <ArrowUpNarrowWide size={14} /> : <ArrowDownWideNarrow size={14} />}
          </IconButton>
        </div>
        <div>
          <select
            aria-label="Headline topic"
            value={query.topic}
            onChange={(e) => change({ topic: e.target.value as NewsTopic })}
          >
            {topics.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <IconButton
            label="Save news filter"
            disabled={!scope || saved.length >= maxSearches}
            onClick={() => edit('')}
          >
            <Star size={14} />
          </IconButton>
        </div>
        {!!saved.length && (
          <div>
            <select
              aria-label="Saved news filters"
              value={selected}
              onChange={(e) => {
                const item = saved.find((s) => s.name === e.target.value)
                change(item ?? baseNews)
                select(item?.name ?? '')
              }}
            >
              <option value="">Saved filters · Reset</option>
              {saved.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <IconButton label="Delete news filter" disabled={!selected} onClick={() => remove(selected)}>
              <Trash2 size={13} />
            </IconButton>
          </div>
        )}
        {!single && all.length > digestSize && (
          <Pages
            unit="news symbols"
            i={page}
            size={digestSize}
            total={all.length}
            go={(v) => {
              choosePage(v)
              turn(0)
            }}
          />
        )}
        {!single && !!symbols.length && <small>{symbols.join(' · ')}</small>}
      </div>
      {simulated && <div className="sg-meta">Simulated headlines · Demo wire</div>}
      {saved.length >= maxSearches && (
        <div className="sg-meta">12 filters saved. Remove one to add another.</div>
      )}
      {query.topic !== 'Any topic' && (
        <div className="sg-meta">
          Topic matches headline wording{single ? ' and analyst labels' : ''}.
        </div>
      )}
      {issue && (
        <div className="sg-meta" role="status">
          {issue}
        </div>
      )}
      {failed && <span role="alert">Could not save news filters.</span>}
      {!!skipped && <div className="sg-meta">{skipped} entries omitted.</div>}
      {!issue && !matches.length && (
        <div className="sg-meta">{loading ? 'Loading headlines…' : 'No matching headlines.'}</div>
      )}
      {matches.slice(index * 8, (index + 1) * 8).map((r, i) => (
        <article key={i}>
          <span>{r.title}</span>
          <small>
            {r.publisher} · {r.date.length === 10 ? r.date : storyTime(r.date)}
          </small>
          {r.symbols.length > 0 && (
            <div className="sn-links">
              {r.symbols.map((s) => (
                <button type="button" key={s} title={'Select ' + s} onClick={() => onSelect(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </article>
      ))}
      {matches.length > 8 && (
        <Pages unit="headlines" i={index} size={8} total={matches.length} go={turn} />
      )}
      {name !== null && (
        <Dialog title="Save news filter" close={() => edit(null)}>
          <form
            className="modal-body sn-save"
            onSubmit={(e) => {
              e.preventDefault()
              if (!spare || !scope || saved.length >= maxSearches) return
              const next = savedNews([...saved, { ...query, words: query.words.trim(), name: clean }])
              if (next.length <= saved.length) return
              save(next)
              select(clean)
              edit(null)
            }}
          >
            <label>
              News filter name
              <input
                autoFocus
                value={name}
                maxLength={32}
                autoComplete="off"
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <span>
              {scope?.label} · {query.topic} · {query.oldest ? 'Oldest' : 'Newest'} first
            </span>
            <small>
              {query.words || 'All headlines'} · {simulated ? 'On this browser' : 'This session only'}
            </small>
            {!spare && name && <span role="alert">Use a unique name.</span>}
            <button disabled={!spare || !scope}>Save filter</button>
          </form>
        </Dialog>
      )}
      {!!removed && (
        <Dialog title="Remove saved search" close={() => remove('')}>
          <div className="modal-body sn-save">
            <span>Remove “{removed}” from news filters?</span>
            <button type="button" onClick={() => remove('')}>
              Keep filter
            </button>
            <button
              type="button"
              onClick={() => {
                save(saved.filter((s) => s.name !== removed))
                select('')
                remove('')
              }}
            >
              Remove filter
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
