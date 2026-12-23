import { providerLabel } from '../lib/workstationTransport.ts'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowUpRight,
  Bell,
  BellRing,
  CheckCheck,
  Clock3,
  NotebookPen,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { timestamp, shareValue, time, tradingDay } from '../lib/format.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { fillKey, type PaperFill } from './paperFill.ts'
import {
  type Direction,
  type Note,
  type AlertField,
  fields,
  alertValue,
  validThreshold,
  checkQuote,
  matches,
  MAX_AGE,
  MAX_TEXT,
} from './state.ts'
import type { JournalControls } from './useJournal.ts'
import './journal.css'

export interface JournalProps {
  initialPrice?: { price: number; direction: Direction }
  controls: JournalControls
  symbol: string
  quote?: Quote | null
  source: Source
  initialView: 'alerts' | 'notes'
  onOpen: (symbol: string) => void
}
const label = (d: Direction) => (d === 'above' ? '≥' : '≤')
const fullDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
})

function Remove({ onDelete, subject }: { onDelete: () => void; subject: string }) {
  // Keep the original action while confirming so an external edit cannot silently
  // substitute the newer version for the item the user meant to remove.
  const [confirm, setConfirm] = useState<(() => void) | null>(null)
  if (confirm)
    return (
      <div className="jr-delete">
        <button
          type="button"
          className="jr-danger"
          onClick={() => {
            setConfirm(null)
            confirm()
          }}
        >
          Delete
        </button>
        <button type="button" onClick={() => setConfirm(null)}>
          Keep
        </button>
      </div>
    )
  return (
    <button
      type="button"
      aria-label={'Delete ' + subject}
      title={'Delete ' + subject}
      className="jr-icon"
      onClick={() => setConfirm(() => onDelete)}
    >
      <Trash2 size={14} />
    </button>
  )
}

function Open({ symbol, onOpen }: Pick<JournalProps, 'symbol' | 'onOpen'>) {
  return (
    <button type="button" className="jr-open" title={'Open ' + symbol} onClick={() => onOpen(symbol)}>
      {symbol}
      <ArrowUpRight size={11} />
    </button>
  )
}

function Alerts({
  initialPrice,
  controls: c,
  symbol,
  quote,
  source,
  onOpen,
  initialView,
}: JournalProps) {
  const [direction, setDirection] = useState<Direction>(initialPrice?.direction ?? 'above')
  const [amount, setAmount] = useState(initialPrice ? String(Number(initialPrice.price.toFixed(4))) : '')
  const [feedback, setFeedback] = useState('')
  const [field, setField] = useState<AlertField>('last')
  const [repeat, setRepeat] = useState(false)
  const percent = field === 'change'
  const volume = field === 'volume'
  const tick = c.ready ? checkQuote(quote, symbol, c.asOf, field) : null
  const last = tick?.last ?? null
  const limit = Number(amount)
  const valid = /^-?(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(amount.trim()) && validThreshold(limit, field)
  const immediate = last !== null && valid && matches(direction, last, limit)
  const enabled = c.alerts.filter((a) => a.enabled).length
  const change = (input: string) => {
    setFeedback('')
    setAmount(input)
  }
  const preset = (offset: number) => {
    if (last === null) return
    const basis = percent ? last + offset * 100 : last * (1 + offset)
    const formatted = basis.toFixed(volume ? 0 : 4)
    change(String(Number(formatted)))
    setDirection(offset < 0 || (!offset && Number(formatted) > last) ? 'below' : 'above')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) {
      setFeedback(
        volume
          ? 'Enter a whole number of shares, zero or higher.'
          : percent
            ? 'Enter a percentage of −100 or higher with up to four decimal places.'
            : field === 'spread'
              ? 'Enter a non-negative spread with up to four decimal places.'
              : 'Enter a positive price with up to four decimal places.',
      )
      return
    }
    const err = c.addAlert(symbol, direction, limit, field, repeat)
    if (!err) setAmount('')
    setFeedback(err)
  }
  return (
    <>
      {initialPrice && (
        <div className="jr-info">
          This alert uses a fixed price. Moving the drawing later won’t change it.
        </div>
      )}
      <form onSubmit={submit} className="jr-alert-form">
        <div className="jr-top">
          <b>{symbol}</b>
          <span>
            {last !== null ? fields[field] + ' ' + alertValue(last, field) : 'Waiting for fresh data'}
          </span>
          {tick && <span className="jr-time">{timestamp(tick.time)}</span>}
        </div>
        <div className="jr-options">
          <select
            aria-label="Alert field"
            value={field}
            onChange={(e) => {
              setField(e.target.value as AlertField)
              change('')
            }}
          >
            {Object.entries(fields).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
                {id === 'change' ? ' (%)' : ''}
              </option>
            ))}
          </select>
          <select
            aria-label="Alert frequency"
            value={repeat ? 'repeat' : 'once'}
            onChange={(e) => setRepeat(e.target.value === 'repeat')}
          >
            <option value="once">Trigger once</option>
            <option value="repeat">Repeat on recross</option>
          </select>
        </div>
        <div className="jr-inputs">
          <select
            aria-label="Alert condition"
            value={direction}
            onChange={(e) => {
              setFeedback('')
              setDirection(e.target.value as Direction)
            }}
          >
            <option value="above">At or above</option>
            <option value="below">At or below</option>
          </select>
          <label className="jr-amount">
            <span>{percent ? '%' : volume ? '#' : '$'}</span>
            <input
              type="text"
              data-focus={initialView === 'alerts' ? true : undefined}
              inputMode={percent ? 'text' : volume ? 'numeric' : 'decimal'}
              aria-label={volume ? 'Alert volume' : percent ? 'Alert percentage' : 'Alert price'}
              placeholder={
                last !== null
                  ? String(Number(last.toFixed(volume ? 0 : 4)))
                  : volume
                    ? 'Shares'
                    : percent
                      ? 'Change'
                      : 'Price'
              }
              value={amount}
              onChange={(e) => change(e.target.value)}
              maxLength={16}
              autoComplete="off"
              aria-invalid={!!amount && !valid}
            />
          </label>
          <button className="jr-primary" type="submit">
            <Plus size={14} /> Add alert
          </button>
        </div>
        <div className="jr-presets">
          <button type="button" disabled={!tick} onClick={() => preset(-0.01)}>
            {percent ? '−1 pt' : '−1%'}
          </button>
          <button type="button" disabled={!tick} onClick={() => preset(0)}>
            {field === 'last' ? 'Use last' : 'Use now'}
          </button>
          <button type="button" disabled={!tick} onClick={() => preset(0.01)}>
            {percent ? '+1 pt' : '+1%'}
          </button>
          <span aria-live="polite">
            {immediate
              ? 'Condition already met'
              : source === 'demo'
                ? 'Frozen demo'
                : percent
                  ? 'From prior close'
                  : volume
                    ? 'Uses trade time'
                    : fields[field]}
          </span>
        </div>
      </form>
      {feedback && (
        <div role="alert" className="jr-error">
          {feedback}
        </div>
      )}
      <div className="jr-info">
        <Clock3 size={13} />
        <span>
          In-app alerts use quotes up to {MAX_AGE}s old while this workspace is open and visible. Gaps
          are skipped.{' '}
          {repeat && 'A repeat needs a newer quote outside the condition before it can trigger again. '}
          {volume && 'Volume uses the last trade time. '}
          {percent && 'Day change is measured from the previous close. '}
          {source === 'demo' ? 'Test on the frozen demo clock.' : ''}
        </span>
      </div>
      <div className="jr-list">
        <div className="jr-caption">
          <b>Rules</b>
          <span>{enabled} active</span>
        </div>
        {c.alerts.length === 0 && (
          <p className="jr-empty">No alerts yet. Choose a level for {symbol} above.</p>
        )}
        {c.alerts.map((a) => {
          const validQuote = c.quoteFor(a.symbol, a.field)
          const status = a.enabled
            ? validQuote
              ? a.latched
                ? 'Resetting'
                : 'Active'
              : 'Waiting'
            : a.triggeredAt
              ? 'Triggered'
              : 'Paused'
          const title = a.enabled ? 'Pause' : a.triggeredAt ? 'Rearm' : 'Resume'
          return (
            <div className="jr-row" key={a.id}>
              <div className="jr-rule">
                <Open symbol={a.symbol} onOpen={onOpen} />
                <span>
                  {fields[a.field ?? 'last']} {label(a.direction)} {alertValue(a.threshold, a.field)}
                  {a.repeat ? ' · Repeat' : ''}
                </span>
                <small
                  className={'jr-' + status.toLowerCase()}
                  title={
                    a.triggeredAt
                      ? timestamp(a.triggeredAt)
                      : validQuote
                        ? a.latched
                          ? 'Waiting for a quote outside the condition'
                          : timestamp(validQuote.time)
                        : 'Waiting for fresh data'
                  }
                >
                  {status}
                </small>
              </div>
              <div className="jr-actions">
                <button
                  className="jr-icon"
                  title={title + ' ' + a.symbol}
                  aria-label={title + ' ' + a.symbol + ' alert'}
                  onClick={() => setFeedback(c.setEnabled(a.id, !a.enabled))}
                >
                  {a.enabled ? <Pause size={13} /> : <Play size={13} />}
                </button>
                <Remove
                  subject={a.symbol + ' alert'}
                  onDelete={() => {
                    c.deleteAlert(a.id)
                    setFeedback('')
                  }}
                />
              </div>
            </div>
          )
        })}
        <div className="jr-caption">
          <b>Recent triggers</b>
          <span>{c.entries.length}</span>
          {c.unread > 0 && (
            <button onClick={c.markRead}>
              <CheckCheck size={13} /> Mark read
            </button>
          )}
        </div>
        {c.entries.length === 0 && (
          <p className="jr-empty">Triggered values and observation times will appear here.</p>
        )}
        {c.entries.map((e) => (
          <div className="jr-row" key={e.id}>
            <div className="jr-trigger">
              <div className="jr-rule">
                <BellRing size={13} className={e.read ? '' : 'jr-triggered'} />
                <Open symbol={e.symbol} onOpen={onOpen} />
                <b>
                  {e.drawing ?? fields[e.field ?? 'last']} {alertValue(e.price, e.field)}
                </b>
                <span>
                  {e.drawing ? 'Crossed ' + e.direction : label(e.direction)}{' '}
                  {alertValue(e.threshold, e.field)}
                </span>
              </div>
              {e.drawingNote && <span>{e.drawingNote}</span>}
              <span title={'Quote at ' + timestamp(e.quoteTime)}>
                {timestamp(e.at)}
                {source === 'demo' ? ' · Demo' : ''}
              </span>
            </div>
            <Remove subject={e.symbol + ' trigger'} onDelete={() => c.deleteEntry(e.id)} />
          </div>
        ))}
      </div>
    </>
  )
}

type NoteProps = Pick<JournalProps, 'symbol' | 'onOpen' | 'initialView'> & {
  controls: Pick<JournalControls, 'notes' | 'submitNote' | 'deleteNote' | 'unsaved'>
  fill?: PaperFill
}

function FillSummary({ fill }: { fill: PaperFill }) {
  const [id, ...suffix] = fill.orderId.split('_')
  return (
    <div className="jr-fill">
      <strong className={fill.side === 'buy' ? 'positive' : 'negative'}>
        {fill.side === 'buy' ? 'Bought' : 'Sold'} {fill.quantity.toLocaleString('en-US')} {fill.symbol} @{' '}
        {shareValue(fill.price)}
      </strong>
      <span>
        {tradingDay(fill.at)} · {time(fill.at)} ET
      </span>
      <span title={'Paper order ' + fill.orderId}>Paper #{[id.slice(0, 8), ...suffix].join('_')}</span>
    </div>
  )
}

export function PaperNotes(props: NoteProps & { fill: PaperFill }) {
  return (
    <div className="jr-shell">
      {props.controls.unsaved && <StorageWarning />}
      <Notes {...props} />
    </div>
  )
}

function StorageWarning() {
  return (
    <div role="status" className="jr-error">
      The journal couldn’t sync with browser storage. Changes will be lost on reload.
    </div>
  )
}

function Notes({ symbol, controls: c, onOpen, initialView, fill }: NoteProps) {
  const [all, setAll] = useState(false)
  const [fillsOnly, setFillsOnly] = useState(false)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<Note | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const editingSymbol = editing?.symbol ?? symbol
  const notes = c.notes.filter((n) =>
    fill
      ? n.fill && fillKey(n.fill) === fillKey(fill)
      : (all || n.symbol === symbol) && (!fillsOnly || n.fill),
  )
  const context = fill ?? editing?.fill
  const edit = (n: Note) => {
    if (!editing) setDraft(text)
    setText(n.text)
    setEditing(n)
    setError('')
    editor.current?.focus()
  }
  const close = () => {
    setEditing(null)
    setText(editing ? draft : '')
    setDraft('')
    setError('')
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    const result = c.submitNote(editingSymbol, text, editing ?? undefined, editing ? undefined : fill)
    if (result) setError(result)
    else {
      // A general ticker note would otherwise be hidden by the fill filter.
      if (!editing) setFillsOnly(false)
      close()
    }
  }
  return (
    <>
      <form className="jr-note-form" onSubmit={save}>
        <div className="jr-top">
          <b>{editingSymbol}</b>
          <span>{editing ? 'Editing a note' : fill ? 'New fill note' : 'New note'}</span>
          <span className="jr-time">{text.length.toLocaleString()} / 1,200</span>
        </div>
        {context && <FillSummary fill={context} />}
        <textarea
          ref={editor}
          data-focus={initialView === 'notes' ? true : undefined}
          aria-label={'Note for ' + editingSymbol}
          rows={3}
          maxLength={MAX_TEXT}
          value={text}
          placeholder={
            context
              ? 'Why this trade? What worked? What would you change?'
              : 'What did you notice? What would change your view?'
          }
          onChange={(e) => {
            setText(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="jr-note-actions">
          <span>{ephemeral || c.unsaved ? 'Cleared on reload' : 'Saved in this browser'}</span>
          {editing && (
            <button type="button" onClick={close}>
              Cancel
            </button>
          )}
          <button className="jr-primary" type="submit" disabled={!text.trim()}>
            {editing ? 'Save changes' : 'Save note'}
          </button>
        </div>
        {error && (
          <div className="jr-error" role="alert">
            {error}
          </div>
        )}
      </form>
      <div className="jr-list">
        <div className="jr-caption jr-timeline">
          <b>{fill ? 'This fill' : 'Timeline'}</b>
          <span aria-live="polite" aria-atomic="true">
            {notes.length}
          </span>
          {!fill && (
            <>
              <button aria-pressed={fillsOnly} onClick={() => setFillsOnly(!fillsOnly)}>
                Paper fills
              </button>
              <button aria-pressed={all} onClick={() => setAll(!all)}>
                {all ? symbol + ' only' : 'All symbols'}
              </button>
            </>
          )}
        </div>
        {!notes.length && (
          <p className="jr-empty">
            {fill
              ? 'No notes for this fill yet.'
              : fillsOnly
                ? 'Add notes to a stock fill in Monitor → Account Statement.'
                : all
                  ? 'No notes yet.'
                  : 'No notes for ' + symbol + ' yet.'}
          </p>
        )}
        {notes.map((n) => (
          <article className="jr-note" key={n.id}>
            <div className="jr-row">
              <div className="jr-note-meta">
                <Open symbol={n.symbol} onOpen={onOpen} />
                <span title={fullDate.format(n.createdAt * 1000) + ' ET'}>
                  {n.editedAt ? 'Edited ' : ''}
                  {timestamp(n.editedAt ?? n.createdAt)}
                </span>
              </div>
              <div className="jr-actions">
                <button
                  className="jr-icon"
                  title="Edit note"
                  aria-label={'Edit ' + n.symbol + ' note'}
                  onClick={() => edit(n)}
                  disabled={!!editing}
                >
                  <Pencil size={13} />
                </button>
                {editing?.id !== n.id && (
                  <Remove subject={n.symbol + ' note'} onDelete={() => setError(c.deleteNote(n))} />
                )}
              </div>
            </div>
            {!fill && n.fill && <FillSummary fill={n.fill} />}
            <p>{n.text}</p>
          </article>
        ))}
      </div>
    </>
  )
}

function JournalContent(props: JournalProps) {
  const { controls: c, source, initialView } = props
  const [tab, setTab] = useState(initialView)
  const { markRead } = c
  useEffect(() => {
    if (tab === 'alerts') markRead()
  }, [tab, markRead])
  if (c.source !== source) return <div role="status">Updating journal…</div>
  return (
    <div className="jr-shell">
      <div className="jr-tabs">
        <button aria-pressed={tab === 'alerts'} onClick={() => setTab('alerts')}>
          <Bell size={14} /> Alerts{c.unread > 0 ? ' (' + c.unread + ')' : ''}
        </button>
        <button aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>
          <NotebookPen size={14} /> Notes
        </button>
        <span>
          {source === 'demo' ? 'Demo' : providerLabel} · {ephemeral ? 'This page' : 'Local'}
        </span>
      </div>
      {c.unsaved && <StorageWarning />}
      <div hidden={tab !== 'alerts'}>
        <Alerts {...props} />
      </div>
      <div hidden={tab !== 'notes'}>
        <Notes {...props} />
      </div>
    </div>
  )
}

export function Journal(props: JournalProps) {
  return <JournalContent key={props.source + ':' + props.symbol + ':' + props.initialView} {...props} />
}
