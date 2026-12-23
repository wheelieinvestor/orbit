import { useMemo, useState, useLayoutEffect, useRef, type PointerEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { decimalInput, distribution, groups, type Bin, type Measures, type Rule } from './criteria.ts'
import './ranges.css'

type Limits = Pick<Rule<string>, 'min' | 'max'>
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
function endpoints(bins: Bin[], from: number, to: number) {
  const slice = bins.slice(Math.min(from, to), Math.max(from, to) + 1).filter((b) => b.count)
  if (!slice.length) return null
  return {
    min: decimalInput(slice[0].lo),
    max: decimalInput(slice.at(-1)!.hi),
    count: slice.reduce((sum, b) => sum + b.count, 0),
  }
}

export function Histogram<T>({
  rows,
  read,
  label,
  min,
  max,
  select,
}: Limits & {
  rows: T[]
  read: (row: T) => number | null
  label: string
  select: (v: Limits) => void
}) {
  const { bins, peak, matched, eligible } = useMemo(
    () => distribution(rows.map(read), min, max),
    [rows, read, min, max],
  )
  const [hover, hoverBin] = useState<number | null>(null)
  const [from, setFrom] = useState<number | null>(null)
  const start = useRef<number | null>(null)
  const preview = hover == null ? null : endpoints(bins, from ?? hover, hover)
  const info = preview
    ? number.format(+preview.min) +
      (preview.min === preview.max ? '' : ' – ' + number.format(+preview.max)) +
      ' · ' +
      preview.count
    : hover === null
      ? null
      : 'Empty range'
  const hint =
    'Pick a bar or drag across a range. Use the arrow keys, then Enter. Delete clears the range.'
  function locate(e: PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return Math.max(
      0,
      Math.min(bins.length - 1, Math.floor(((e.clientX - box.left) / box.width) * bins.length)),
    )
  }
  function stop() {
    start.current = null
    setFrom(null)
    hoverBin(null)
  }
  function choose(a: number, b: number) {
    const selection = endpoints(bins, a, b)
    if (selection) select({ min: selection.min, max: selection.max })
  }
  return (
    <div className="sc-hist" title={info || hint}>
      <button
        type="button"
        className="sc-brush"
        disabled={!eligible}
        aria-label={
          label +
          ' distribution, ' +
          matched +
          (matched === 1 ? ' match out of ' : ' matches out of ') +
          eligible +
          ' measured. ' +
          hint
        }
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = locate(e)
          setFrom(start.current)
          hoverBin(start.current)
        }}
        onPointerMove={(e) => {
          if (e.isPrimary) hoverBin(locate(e))
        }}
        onPointerUp={(e) => {
          if (!e.isPrimary || start.current === null) return
          choose(start.current, locate(e))
          stop()
        }}
        onPointerLeave={() => {
          if (start.current === null) stop()
        }}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onBlur={stop}
        onKeyDown={(e) => {
          const current = hover ?? 0
          if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
            e.preventDefault()
            e.stopPropagation()
            setFrom(e.shiftKey ? (from ?? current) : null)
            hoverBin(
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? bins.length - 1
                  : Math.max(0, Math.min(bins.length - 1, current + (e.key === 'ArrowLeft' ? -1 : 1))),
            )
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            choose(from ?? current, current)
          } else if (e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault()
            select({ min: '', max: '' })
            stop()
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            stop()
          }
        }}
        onClick={(e) => {
          if (e.detail === 0 && hover != null) choose(from ?? hover, hover)
        }}
      >
        {bins.map((b, i) => (
          <i
            key={i}
            data-pick={
              (hover !== null &&
                i >= Math.min(from ?? hover, hover) &&
                i <= Math.max(from ?? hover, hover)) ||
              undefined
            }
            style={{ height: b.count ? Math.max(9, (b.count / peak) * 100) + '%' : '1px' }}
          >
            {!!b.count && <span style={{ height: (b.inside / b.count) * 100 + '%' }} />}
          </i>
        ))}
      </button>
      <span
        title={info ?? rows.length - eligible + ' missing · ' + hint}
        aria-live={hover === null ? 'off' : 'polite'}
      >
        {info ??
          (eligible
            ? matched.toLocaleString('en-US') + ' / ' + eligible.toLocaleString('en-US')
            : 'No values')}
      </span>
    </div>
  )
}

export function RangeEditor<T, K extends string>({
  rows,
  rules,
  fields,
  measure,
  limit,
  update,
  label,
  extra,
}: {
  rows: T[]
  rules: Rule<K>[]
  fields: Partial<Measures<K>>
  measure: (r: T, key: K) => number | null
  limit: number
  update: (r: Rule<K>[]) => void
  label: string
  extra?: { label: string; fields: K[] }
}) {
  const available = Object.keys(fields) as K[]
  const body = useRef<HTMLDivElement>(null)
  function change(index: number, part: Partial<Rule<K>>) {
    update(rules.map((old, i) => (i === index ? { ...old, ...part } : old)))
  }
  function add(group: Rule<K>['group'], choices = available) {
    const field = choices.find((k) => !rules.some((r) => r.field === k)) ?? choices[0]
    adding.current = true
    update([...rules, { group, field, min: '', max: '' }])
  }
  const adding = useRef(false)
  useLayoutEffect(() => {
    if (!adding.current) return
    adding.current = false
    const fresh = body.current?.lastElementChild
    fresh?.querySelectorAll('select')[1]?.focus({ preventScroll: true })
    if (fresh && body.current) body.current.scrollTop = body.current.scrollHeight
  }, [rules.length])
  return (
    <div className="sc-rules" role="group" aria-label={label}>
      <div className="sc-add">
        <b>Condition groups</b>
        {groups.map((g) => (
          <button
            key={g}
            type="button"
            disabled={rules.length >= limit}
            onClick={() => add(g)}
            title={
              g === 'All'
                ? 'Require every All filter'
                : g === 'Any'
                  ? 'Require at least one Any filter'
                  : 'Reject any match in None'
            }
            aria-label={'Add ' + g + ' filter'}
          >
            <Plus size={13} />
            {g}
          </button>
        ))}
        {extra?.fields.length ? (
          <button
            type="button"
            disabled={rules.length >= limit}
            onClick={() => add('All', extra.fields)}
            aria-label={'Add ' + extra.label + ' filter'}
          >
            <Plus size={13} />
            {extra.label}
          </button>
        ) : null}
        <span>
          {rules.length} / {Math.max(limit, 0)} filters
        </span>
        {rules.length > 0 && (
          <button type="button" className="sc-clear" onClick={() => update([])}>
            Clear groups
          </button>
        )}
      </div>
      {rules.length > 0 && (
        <>
          <p>
            Match all, at least one of any, and no exclusions. A blank range is off. Drag across a
            histogram to set its limits.
          </p>
          <div className="sc-rows" ref={body}>
            {rules.map((rule, i) => {
              const def = fields[rule.field]!
              return (
                <div className="sc-rule" key={i} data-group={rule.group}>
                  <select
                    value={rule.group}
                    aria-label={'Group ' + (i + 1)}
                    onChange={(e) => change(i, { group: e.target.value as Rule<K>['group'] })}
                  >
                    {groups.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                  <select
                    value={rule.field}
                    aria-label={'Metric ' + (i + 1)}
                    onChange={(e) => change(i, { field: e.target.value as K, min: '', max: '' })}
                  >
                    {available
                      .filter((k) => !extra?.fields.includes(k))
                      .map((k) => (
                        <option value={k} key={k}>
                          {fields[k]!.label}
                        </option>
                      ))}
                    {extra && (
                      <optgroup label={extra.label}>
                        {extra.fields.map((k) => (
                          <option key={k} value={k}>
                            {fields[k]!.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <div className="sc-inputs">
                    {(['min', 'max'] as const).map((key) => (
                      <input
                        key={key}
                        type="text"
                        inputMode={def.signed ? 'text' : def.whole ? 'numeric' : 'decimal'}
                        aria-label={(key === 'min' ? 'Minimum' : 'Maximum') + ' filter ' + (i + 1)}
                        placeholder={key === 'min' ? 'Min' : 'Max'}
                        value={rule[key]}
                        maxLength={32}
                        onChange={(e) => change(i, { [key]: e.target.value.trim() })}
                      />
                    ))}
                  </div>
                  <Histogram
                    rows={rows}
                    label={def.label}
                    min={rule.min}
                    max={rule.max}
                    read={(r) => measure(r, rule.field)}
                    select={(range) => change(i, range)}
                  />
                  <button
                    type="button"
                    aria-label={'Remove filter ' + (i + 1)}
                    onClick={() => update(rules.filter((_, j) => i !== j))}
                  >
                    <X size={14} />
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
