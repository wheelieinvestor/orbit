import { useRef, useState } from 'react'
import { Dialog } from '../components/Core.tsx'
import { functionTopics, searchTopics } from './functionHelp.ts'
import './functionHelp.css'

const groups = [...new Set(functionTopics.map((t) => t.group))]
export function FunctionHelp({
  initial,
  close,
  replace,
  insert,
  canInsert,
}: {
  initial: string
  close: () => void
  replace: (sample: string) => void
  insert: (expression: string) => void
  canInsert: (expression: string) => boolean
}) {
  const [query, search] = useState(initial)
  const [group, filter] = useState('')
  const [index, select] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const matches = searchTopics(query, group)
  const current = matches[index]
  const expression = current?.expression
  function reset() {
    select(0)
    if (list.current) list.current.scrollTop = 0
  }
  function move(next: number) {
    const position = Math.max(0, Math.min(next, matches.length - 1))
    list.current?.querySelectorAll('button')[position]?.focus()
  }
  return (
    <Dialog title="Function help" wide close={close}>
      <div className="sl-help">
        <div className="sl-help-search">
          <input
            aria-label="Search functions"
            data-focus
            placeholder="Search names, examples or syntax"
            value={query}
            maxLength={80}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'Enter') {
                e.preventDefault()
                move(index)
              }
            }}
          />
          <select
            aria-label="Function category"
            value={group}
            onChange={(e) => {
              filter(e.target.value)
              reset()
            }}
          >
            <option value="">All topics</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <span role="status">
            {matches.length} {matches.length === 1 ? 'match' : 'matches'}
          </span>
        </div>
        {current ? (
          <div className="sl-help-body">
            <div ref={list} role="group" aria-label="Search results" className="sl-help-list">
              {matches.map((topic, i) => (
                <button
                  key={topic.name}
                  type="button"
                  aria-pressed={i === index}
                  tabIndex={i === index ? 0 : -1}
                  onFocus={() => select(i)}
                  onClick={() => select(i)}
                  onKeyDown={(e) => {
                    const destination =
                      e.key === 'ArrowDown'
                        ? i + 1
                        : e.key === 'ArrowUp'
                          ? i - 1
                          : e.key === 'Home'
                            ? 0
                            : e.key === 'End'
                              ? matches.length - 1
                              : null
                    if (destination !== null) {
                      e.preventDefault()
                      move(destination)
                    }
                  }}
                >
                  {topic.name}
                </button>
              ))}
            </div>
            <section aria-label="Function details" className="sl-help-detail" key={current.name}>
              <small>{current.group}</small>
              <h3>{current.name}</h3>
              <p>{current.notes}</p>
              <div className="sl-help-actions">
                <button
                  type="button"
                  className="sl-help-example"
                  onClick={() => replace(current.sample)}
                >
                  Use example
                </button>
                {expression && (
                  <button
                    type="button"
                    disabled={!canInsert(expression)}
                    onClick={() => insert(expression)}
                  >
                    Insert expression
                  </button>
                )}
              </div>
              <p className="sl-help-hint">
                Use example replaces the draft.{' '}
                {expression &&
                  (canInsert(expression)
                    ? 'Insert edits only the selection or cursor position. '
                    : 'Shorten the draft to insert a call. ')}
                Use Undo to restore it or Run test to apply.
              </p>
              <pre>
                <code>{current.sample}</code>
              </pre>
            </section>
          </div>
        ) : (
          <div className="sl-help-empty">
            <b>No matching topics</b>
            <p>
              Try a shorter name or clear the category. Formulas use one symbol and interval. External
              data, custom functions and live orders are unavailable.
            </p>
            <button
              type="button"
              onClick={() => {
                filter('')
                search('')
                reset()
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>
    </Dialog>
  )
}
