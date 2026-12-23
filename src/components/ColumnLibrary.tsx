import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from './Core.tsx'
import { columnName, maxColumnSets, type ColumnSet } from '../lib/quoteColumns.ts'
import './quote-columns.css'

export function ColumnLibrary<T extends string>({
  columns,
  defaults,
  custom,
  apply,
  save,
  failed = false,
  sidebar = false,
  hint,
}: {
  columns: T[]
  defaults: ColumnSet<T>[]
  custom: ColumnSet<T>[]
  apply: (columns: T[]) => void
  save: (sets: ColumnSet<T>[]) => void
  failed?: boolean
  sidebar?: boolean
  hint: string
}) {
  const all = [...defaults, ...custom]
  const [selected, select] = useState(
    () => [...custom, ...defaults].find((s) => s.columns.join() === columns.join())?.name ?? '',
  )
  const [name, edit] = useState(selected)
  const [remove, confirm] = useState(false)
  const [message, tell] = useState('')
  const active = custom.find((s) => s.name === selected)
  const current = all.find((s) => s.name === selected)
  const nextName = columnName(name)
  const duplicate = all.some((s) => s.name.toLowerCase() === nextName.toLowerCase())
  const index = all.findIndex((s) => s.name === selected)
  const truncated = sidebar && !!active && active.columns.length > 2
  const pick = (value: string) => {
    const found = all.find((s) => s.name === value)
    if (found) apply(found.columns)
    select(found?.name ?? '')
    edit(found?.name ?? '')
    confirm(false)
    tell('')
  }
  const store = (mode: 'save' | 'rename' | 'update') => {
    if (!columns.length && mode !== 'rename') return
    if (mode === 'save' && custom.length >= maxColumnSets) return
    if (mode !== 'update' && (duplicate || !nextName)) return
    if (mode === 'update' && truncated) return
    const label = mode === 'update' ? selected : nextName
    if (mode === 'save') save([...custom, { name: label, columns }])
    else if (active)
      save(
        custom.map((s) =>
          s === active ? { name: label, columns: mode === 'rename' ? s.columns : columns } : s,
        ),
      )
    else return
    select(label)
    edit(label)
    tell('Saved “' + label + '”.')
  }
  return (
    <div className="qc-library" role="group" aria-label="Column sets">
      <div className="qc-row">
        <IconButton
          label="Previous column set"
          onClick={() => pick(all[index <= 0 ? all.length - 1 : index - 1].name)}
        >
          <ChevronLeft size={15} />
        </IconButton>
        <select aria-label="Column set" value={selected} onChange={(e) => pick(e.target.value)}>
          <option value="">Current columns</option>
          <optgroup label="Presets">
            {defaults.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} · {s.columns.length}
              </option>
            ))}
          </optgroup>
          {custom.length > 0 && (
            <optgroup label="My sets">
              {custom.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} · {s.columns.length}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <IconButton label="Next column set" onClick={() => pick(all[(index + 1) % all.length].name)}>
          <ChevronRight size={15} />
        </IconButton>
        <button type="button" disabled={!current} onClick={() => pick(selected)}>
          Restore
        </button>
      </div>
      {remove && active ? (
        <div className="qc-row">
          <span>Delete “{active.name}”?</span>
          <button type="button" onClick={() => confirm(false)}>
            Keep set
          </button>
          <button
            type="button"
            onClick={() => {
              save(custom.filter((s) => s !== active))
              pick(defaults[0].name)
              tell('Deleted “' + active.name + '”.')
            }}
          >
            Delete set
          </button>
        </div>
      ) : (
        <>
          <div className="qc-row">
            <input
              aria-label="Column set name"
              value={name}
              onFocus={(e) => {
                if (name === selected) e.currentTarget.select()
              }}
              onChange={(e) => {
                edit(e.target.value)
                tell('')
              }}
              placeholder="Name this set"
              maxLength={36}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  store('save')
                }
              }}
            />
            <button
              type="button"
              disabled={!columns.length || !nextName || duplicate || custom.length >= maxColumnSets}
              onClick={() => store('save')}
            >
              Save as
            </button>
            {active && (
              <button type="button" disabled={!nextName || duplicate} onClick={() => store('rename')}>
                Rename
              </button>
            )}
          </div>
          {active && (
            <div className="qc-row">
              <button
                type="button"
                disabled={!columns.length || truncated || active.columns.join() === columns.join()}
                onClick={() => store('update')}
              >
                Update set
              </button>
              <button type="button" onClick={() => confirm(true)}>
                Delete…
              </button>
            </div>
          )}
        </>
      )}
      <small role="status">
        {failed
          ? 'Could not save column sets.'
          : duplicate && nextName !== selected
            ? 'Choose an unused name.'
            : name && !nextName
              ? 'Use a name up to 36 characters.'
              : message ||
                (custom.length >= maxColumnSets
                  ? '24 sets saved. Delete one before saving another.'
                  : hint)}
      </small>
    </div>
  )
}
