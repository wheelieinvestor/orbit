import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { reordered } from '../lib/quoteColumns.ts'
import { IconButton } from './Core.tsx'
import './quote-columns.css'

export function ColumnChooser<T extends string>({
  columns,
  set,
  fields,
  nameOf,
  min,
  max,
  hint,
  searchLabel,
}: {
  columns: T[]
  set: (next: T[]) => void
  fields: readonly T[]
  nameOf: (key: T) => string
  min: number
  max: number
  hint: string
  searchLabel: string
}) {
  const [search, find] = useState('')
  const available = fields.filter(
    (k) => !columns.includes(k) && nameOf(k).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const swap = (i: number, step: number) => set(reordered(columns, i, i + step))
  const full = columns.length >= max
  return (
    <>
      <div className="qc-dual">
        <div>
          <h3>Available</h3>
          <input
            type="search"
            aria-label={searchLabel}
            value={search}
            maxLength={48}
            onChange={(e) => find(e.target.value)}
            placeholder="Find a field"
          />
          <div className="qc-choices">
            {available.map((k) => (
              <button
                type="button"
                key={k}
                aria-label={'Add ' + nameOf(k)}
                disabled={full}
                onClick={() => set([...columns, k])}
              >
                <Plus size={13} />
                {nameOf(k)}
              </button>
            ))}
            {!available.length && <small>No matching fields</small>}
          </div>
        </div>
        <div>
          <h3>
            Displayed · {columns.length}/{max}
          </h3>
          <ol>
            {columns.map((k, i) => {
              const label = nameOf(k)
              return (
                <li key={k}>
                  <span>{label}</span>
                  <IconButton label={'Move ' + label + ' up'} disabled={!i} onClick={() => swap(i, -1)}>
                    <ArrowUp size={13} />
                  </IconButton>
                  <IconButton
                    label={'Move ' + label + ' down'}
                    disabled={i === columns.length - 1}
                    onClick={() => swap(i, 1)}
                  >
                    <ArrowDown size={13} />
                  </IconButton>
                  <IconButton
                    label={'Remove ' + label}
                    disabled={columns.length <= min}
                    onClick={() => set(columns.filter((other) => other !== k))}
                  >
                    <X size={13} />
                  </IconButton>
                </li>
              )
            })}
          </ol>
        </div>
      </div>
      <small>
        {full && columns.length < fields.length ? 'Remove a field before adding another.' : hint}
      </small>
    </>
  )
}
