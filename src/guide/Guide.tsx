import { marketName, type Source } from '../../shared/model.ts'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight, Search, BookOpen, X } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { VenueCodes } from './VenueCodes.tsx'
import type { Destination } from '../desktop/destinations.ts'
import { areas, matchesFor, section, destinationLabel, accessFor } from './guide.ts'
import './guide.css'

export default function Guide({
  source,
  connected,
  portfolio,
  initial,
  close,
  jump,
}: {
  source: Source
  connected: boolean
  portfolio: boolean
  initial: string
  close: () => void
  jump: (d: Destination) => void
}) {
  const [query, search] = useState(initial)
  const [area, setArea] = useState<string>(areas[0])
  const [id, pick] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const entries = matchesFor(query, area)
  const current = entries.find((e) => e.id === id) ?? entries[0]
  const access = current ? accessFor(current, connected, portfolio) : 'Unavailable'
  useEffect(() => {
    detail.current?.scrollTo(0, 0)
    list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [current?.id])
  function step(delta: number, focus = false) {
    if (!current) return
    const index = entries.indexOf(current)
    const next = Math.max(0, Math.min(entries.length - 1, index + delta))
    pick(entries[next].id)
    if (focus) list.current?.querySelectorAll('button')[next]?.focus()
  }
  function filter(value: string) {
    search(value)
    pick('')
    list.current?.scrollTo(0, 0)
  }
  function reset() {
    filter('')
    setArea(areas[0])
    field.current?.focus()
  }
  return (
    <Dialog title="Workstation guide" wide close={close}>
      <div className="og-guide">
        <div className="og-search">
          <div>
            <Search size={16} />
            <input
              ref={field}
              data-focus={window.innerWidth > 680 || undefined}
              aria-label="Search the workstation guide"
              type="search"
              autoComplete="off"
              placeholder="Find a thinkorswim feature"
              maxLength={72}
              value={query}
              onChange={(e) => filter(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  step(e.key === 'ArrowDown' ? 1 : -1)
                }
                if (e.key === 'Enter' && current) {
                  e.preventDefault()
                  detail.current?.focus()
                }
              }}
            />
            {!!query && (
              <IconButton
                label="Clear guide search"
                onClick={() => {
                  filter('')
                  field.current?.focus()
                }}
              >
                <X size={13} />
              </IconButton>
            )}
          </div>
          <select
            aria-label="Guide section"
            value={area}
            onChange={(e) => {
              setArea(e.target.value)
              pick('')
              list.current?.scrollTo(0, 0)
            }}
          >
            {areas.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
        {!current ? (
          <div className="og-empty" role="status">
            <BookOpen size={24} />
            <b>No matching features</b>
            <p>Try a shorter phrase or expand the section filter.</p>
            <button type="button" onClick={reset}>
              Show all topics
            </button>
          </div>
        ) : (
          <div className="og-content">
            <div className="og-browser">
              <div role="status" className="og-hits">
                {entries.length} {entries.length === 1 ? 'topic' : 'topics'}
              </div>
              <div
                className="og-index"
                ref={list}
                role="group"
                aria-label="Matching guide topics"
                onKeyDown={(e) => {
                  const k = e.key
                  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(k)) {
                    e.preventDefault()
                    e.stopPropagation()
                    step(
                      k === 'ArrowDown'
                        ? 1
                        : k === 'ArrowUp'
                          ? -1
                          : k === 'Home'
                            ? -entries.length
                            : entries.length,
                      true,
                    )
                  }
                }}
              >
                {entries.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => pick(item.id)}
                    tabIndex={item === current ? 0 : -1}
                    aria-current={item === current}
                    title={item.title}
                  >
                    <span>
                      <small>{section(item)}</small>
                      {item.title}
                    </span>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </div>
            <article className="og-detail" ref={detail} tabIndex={-1} aria-label="Feature details">
              <small>{section(current)}</small>
              <h3>{current.title}</h3>
              {current.target && <div className="og-path">{destinationLabel(current.target)}</div>}
              <p>{current.how}</p>
              {current.id === '11.5' && <VenueCodes />}
              {access === 'Open' && current.target ? (
                <button
                  className="og-launch"
                  type="button"
                  onClick={() => {
                    if (current.target) jump(current.target)
                  }}
                >
                  {'Open ' + current.target.label}
                  <ChevronRight size={15} />
                </button>
              ) : (
                <strong className="og-locked">{access}</strong>
              )}
              <div className="og-limit">
                <b>What differs in Orbit</b>
                <p>{current.limit}</p>
              </div>
              <a
                href={current.url}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                Schwab reference <ArrowUpRight size={14} />
              </a>
            </article>
          </div>
        )}
        <div className="og-footer">
          {source === 'demo'
            ? 'Demo · Simulated data and orders'
            : marketName(source) + ' data · Paper orders only'}
        </div>
      </div>
    </Dialog>
  )
}
