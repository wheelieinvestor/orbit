import { useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Bell,
  ChartNoAxesCombined,
  CircleHelp,
  FileDown,
  Layers,
  ListOrdered,
  X,
} from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { timestamp } from '../lib/format.ts'
import { categories, matchMessages, toMessageCsv, type Delivered, type MessageType } from './events.ts'
import { useMessages } from './useDeskInbox.ts'
import './messages.css'

const icons = {
  Orders: ListOrdered,
  Options: Layers,
  Alerts: Bell,
  Studies: ChartNoAxesCombined,
  System: CircleHelp,
}
function download(rows: Delivered[]) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([toMessageCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  link.href = url
  link.download = 'Orbit-messages-' + new Date().toISOString().slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
function List({ small }: { small: boolean }) {
  const { source, items, mark, remove, inspect, failed, expand, unread } = useMessages()
  const [term, search] = useState('')
  const [category, choose] = useState<MessageType | 'All'>('All')
  const [onlyNew, filter] = useState(false)
  const [reverse, change] = useState(false)
  const [pending, ask] = useState<Set<string> | null>(null)
  const matches = matchMessages(items, category, term, onlyNew)
  const shown = small ? matches.slice(0, 4) : reverse ? matches.slice().reverse() : matches
  const ids = new Set(shown.map((m) => m.id))
  return (
    <div className={'inbox' + (small ? ' inbox-compact' : '')}>
      {small ? (
        <header>
          <button onClick={expand}>Show all · {unread} unread</button>
        </header>
      ) : (
        <header>
          <input
            type="search"
            aria-label="Search messages"
            placeholder="Symbol or message"
            maxLength={80}
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Message category"
            value={category}
            onChange={(e) => choose(e.target.value as typeof category)}
          >
            {['All', ...categories].map((c) => (
              <option value={c} key={c}>
                {c === 'All' ? 'All categories' : c}
              </option>
            ))}
          </select>
          <button aria-pressed={onlyNew} onClick={() => filter(!onlyNew)}>
            Unread ({unread})
          </button>
          <IconButton
            label={reverse ? 'Show newest first' : 'Show oldest first'}
            onClick={() => change(!reverse)}
          >
            {reverse ? <ArrowDownWideNarrow size={15} /> : <ArrowUpWideNarrow size={15} />}
          </IconButton>
        </header>
      )}
      {!small && (
        <div className="inbox-actions">
          <span>{shown.length} shown</span>
          <button disabled={!shown.some((m) => !m.read)} onClick={() => mark(ids)}>
            Mark shown read
          </button>
          <button disabled={!shown.length} onClick={() => download(shown)}>
            <FileDown size={13} /> CSV
          </button>
          <button disabled={!shown.length} onClick={() => ask(ids)}>
            Dismiss shown
          </button>
        </div>
      )}
      {pending && (
        <div className="inbox-actions">
          <span>Dismiss {pending.size} messages?</span>
          <button onClick={() => ask(null)}>Keep</button>
          <button
            onClick={() => {
              remove(pending)
              ask(null)
            }}
          >
            Confirm dismiss
          </button>
        </div>
      )}
      <div className="inbox-list">
        {!shown.length && (
          <p>
            {items.length ? 'No messages match these filters.' : 'New desk events will appear here.'}
          </p>
        )}
        {shown.map((m) => {
          const Glyph = icons[m.category]
          return (
            <article key={m.id} data-unread={!m.read}>
              <button
                className="inbox-row"
                title={m.symbol ? 'Open ' + m.symbol + ' in its workspace' : 'Mark read'}
                onClick={() => {
                  mark(new Set([m.id]))
                  if (m.symbol) inspect(m)
                }}
              >
                <span>
                  <Glyph size={13} />
                  {m.category}{' '}
                  <time dateTime={new Date(m.received).toISOString()}>
                    {timestamp(m.received / 1000)}
                  </time>
                </span>
                <strong>{m.text}</strong>
                {!small && m.at && (
                  <small>
                    {source === 'demo' ? 'Simulated' : 'Market'} time · {timestamp(m.at)}
                  </small>
                )}
              </button>
              {!small && (
                <IconButton label={'Dismiss ' + m.text} onClick={() => remove(new Set([m.id]))}>
                  <X size={14} />
                </IconButton>
              )}
            </article>
          )
        })}
      </div>
      {!small && (
        <footer>
          {source === 'demo'
            ? 'Simulated events · Saved in this tab'
            : 'Private desk · Clears on reload'}{' '}
          · Last 24 hours, up to 250 messages. Dismissing leaves orders and alerts unchanged.
        </footer>
      )}
      {failed && <p role="status">Messages could not be saved.</p>}
    </div>
  )
}
export default function MessageCenter({ close }: { close?: () => void }) {
  return close ? (
    <Dialog title="Message Center" wide close={close}>
      <List small={false} />
    </Dialog>
  ) : (
    <List small />
  )
}
