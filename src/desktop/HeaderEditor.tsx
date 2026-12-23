import { useState, useRef } from 'react'
import { ArrowUp, ArrowDown, Plus, Trash2, SquarePen, GripVertical } from 'lucide-react'
import { names } from '../../shared/symbols.ts'
import type { Quote } from '../../shared/model.ts'
import { Dialog, IconButton } from '../components/Core.tsx'
import { unitPrice, signed, percent, change, tone } from '../lib/format.ts'
import {
  headerProblem,
  readHeader,
  reorderHeader,
  maxHeaderQuotes,
  type HeaderConfig,
} from './headerModel.ts'
import './headerEditor.css'

export default function HeaderEditor({
  current,
  initial,
  choices,
  quotes,
  apply,
  close,
}: {
  current: HeaderConfig
  initial?: string
  choices: string[]
  quotes: Map<string, Quote>
  apply: (next: HeaderConfig) => void
  close: () => void
}) {
  const [draft, set] = useState(current)
  const { symbols } = draft
  const [edit, replace] = useState(initial)
  const [text, enter] = useState(initial ?? '')
  const field = useRef<HTMLInputElement>(null)
  const drag = useRef('')
  const [error, fail] = useState('')
  const code = text.trim().toUpperCase()
  const problem = headerProblem(symbols, code, edit)
  function choose(symbol?: string) {
    fail('')
    replace(symbol)
    enter(symbol ?? '')
    field.current?.focus()
    field.current?.select()
  }
  function update(next: string[]) {
    set({ ...draft, symbols: next })
    fail('')
  }
  function add() {
    if (problem) {
      fail(problem)
      field.current?.focus()
      return
    }
    update(edit ? symbols.map((s) => (s === edit ? code : s)) : [...symbols, code])
    choose()
  }
  function applyAll() {
    if (edit && !code) {
      fail('Enter a replacement or cancel the edit.')
      field.current?.focus()
      return
    }
    if (code && problem) {
      fail(problem)
      field.current?.focus()
      return
    }
    apply(
      code
        ? { ...draft, symbols: edit ? symbols.map((s) => (s === edit ? code : s)) : [...symbols, code] }
        : draft,
    )
  }
  return (
    <Dialog title="Header quotes" close={close} wide>
      <div className="header-editor">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <label htmlFor="header-ticker">{edit ? 'Replace ' + edit : 'Add a quote'}</label>
          <input
            id="header-ticker"
            data-focus
            ref={field}
            autoComplete="off"
            spellCheck="false"
            autoCapitalize="characters"
            maxLength={15}
            value={text}
            list="header-symbols"
            placeholder="Symbol"
            onChange={(e) => {
              enter(e.target.value)
              fail('')
            }}
          />
          <datalist id="header-symbols">
            {[...new Set([...choices, ...Object.keys(names)])]
              .filter((s) => !symbols.includes(s))
              .map((s) => (
                <option key={s} value={s}>
                  {names[s]}
                </option>
              ))}
          </datalist>
          <button type="submit" className="subtle">
            {edit ? <SquarePen size={14} /> : <Plus size={14} />}
            {edit ? 'Replace' : 'Add'}
          </button>
          {edit && (
            <button type="button" className="subtle" onClick={() => choose()}>
              Cancel edit
            </button>
          )}
        </form>
        {error && <div role="alert">{error}</div>}
        <div className="he-options">
          <label>
            Show change{' '}
            <select
              value={draft.change}
              onChange={(e) => set({ ...draft, change: e.target.value as HeaderConfig['change'] })}
            >
              <option value="both">Net and percent</option>
              <option value="net">Net</option>
              <option value="percent">Percent</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.sparks}
              onChange={(e) => set({ ...draft, sparks: e.target.checked })}
            />{' '}
            Mini charts
          </label>
          <span>
            {symbols.length} / {maxHeaderQuotes}
          </span>
        </div>
        <div className="he-table">
          <div className="he-row he-title">
            <span>Symbol</span>
            <span>Last</span>
            <span>Net</span>
            <span>%</span>
            <span>Order</span>
          </div>
          {symbols.map((s, i) => {
            const quote = quotes.get(s)
            return (
              <div
                className="he-row"
                key={s}
                data-edit={s === edit || undefined}
                draggable
                onDragStart={(e) => {
                  drag.current = s
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', s)
                }}
                onDragOver={(e) => {
                  if (drag.current) e.preventDefault()
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  update(reorderHeader(symbols, drag.current, s))
                  drag.current = ''
                }}
                onDragEnd={() => {
                  drag.current = ''
                }}
              >
                <button
                  className="he-symbol"
                  aria-label={'Edit ' + s + ' header quote'}
                  onClick={() => choose(s)}
                >
                  <GripVertical size={14} />
                  {s}
                </button>
                <span>{unitPrice(quote?.last)}</span>
                <span className={tone(change(quote))}>{signed(change(quote))}</span>
                <span className={tone(percent(quote))}>{signed(percent(quote), '%')}</span>
                <div className="he-move">
                  <IconButton
                    label={'Move ' + s + ' up'}
                    disabled={!i}
                    onClick={() => update(reorderHeader(symbols, s, symbols[i - 1]))}
                  >
                    <ArrowUp size={14} />
                  </IconButton>
                  <IconButton
                    label={'Move ' + s + ' down'}
                    disabled={i === symbols.length - 1}
                    onClick={() => update(reorderHeader(symbols, s, symbols[i + 1]))}
                  >
                    <ArrowDown size={14} />
                  </IconButton>
                  <IconButton
                    label={'Remove ' + s + ' header quote'}
                    disabled={symbols.length === 1}
                    onClick={() => {
                      if (s === edit) choose()
                      update(symbols.filter((v) => v !== s))
                    }}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              </div>
            )
          })}
        </div>
        <p>
          Select a ticker to replace it. Drag rows or use the arrows to reorder. Mini charts appear for
          the first six quotes on wide screens. New prices load after you apply changes.
        </p>
        <footer>
          <button
            className="subtle"
            onClick={() => {
              set(readHeader(null))
              choose()
            }}
          >
            Restore defaults
          </button>
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button className="action" onClick={applyAll}>
            Apply quotes
          </button>
        </footer>
      </div>
    </Dialog>
  )
}
