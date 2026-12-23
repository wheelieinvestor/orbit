import { useRef, useState } from 'react'
import { Dialog } from '../components/Core.tsx'
import {
  buildPreset,
  choicesFor,
  companions,
  parameterLabel,
  presetRole,
  presetSides,
  strategyPresets,
  type Preset,
  type Side,
} from './strategyPresets.ts'
import './strategyPresets.css'

const groups = [...new Set(strategyPresets.map((p) => p.group))]
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
function PresetEditor({
  preset,
  load,
  interval,
}: {
  preset: Preset
  load: (value: string) => void
  interval: string
}) {
  const sides = presetSides(preset)
  const [side, chooseSide] = useState<Side>(sides[0])
  const [partner, pair] = useState('')
  const [changes, update] = useState<Record<string, string>>({})
  const matches = companions(preset)
  const selected = matches.find((c) => c.name === partner)
  const controls = { ...preset.controls, ...selected?.controls }
  const role = presetRole(preset)
  const missing = role === 'Entry' ? 'exit' : 'entry'
  const canSimulate = role === 'Strategy' || !!selected
  let code = '',
    problem = ''
  try {
    code = buildPreset(preset, side, changes, partner)
  } catch (error) {
    problem = error instanceof Error ? error.message : 'Check the parameters.'
  }
  return (
    <section className="sp-detail" aria-label="Preset details">
      <div className="sp-description">
        <small>
          {preset.group} · {sides.join(' / ')} · {role}
        </small>
        <h3>{preset.title}</h3>
        <p>{preset.summary}</p>
        {preset.scope && <p className="sp-limit">{preset.scope}</p>}
        {preset.daily && interval !== '1d' && (
          <p role="status" className="sp-frame">
            The current {interval} interval leaves this signal blank. Choose 1d in Strategy Lab to test
            it.
          </p>
        )}
      </div>
      <div className="sp-options">
        {sides.length > 1 && (
          <label>
            Test side
            <select value={side} onChange={(e) => chooseSide(e.target.value as Side)}>
              {sides.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
        {matches.length > 0 && (
          <label>
            Matching {missing}
            <select
              value={partner}
              onChange={(e) => {
                pair(e.target.value)
                update(
                  Object.fromEntries(
                    Object.entries(changes).filter(([key]) => Object.hasOwn(preset.controls ?? {}, key)),
                  ),
                )
              }}
            >
              <option value="">None · signal only</option>
              {matches.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
        )}
        {Object.entries(controls).map(([key, initial]) => {
          const choices = choicesFor(initial)
          const value = changes[key] ?? String(initial)
          const change = (next: string) => update({ ...changes, [key]: next })
          return (
            <label key={key}>
              {parameterLabel(key)}
              {choices.length ? (
                <select value={value} onChange={(e) => change(e.target.value)}>
                  {choices.map((v) => (
                    <option key={v} value={v}>
                      {v.replace('AverageType.', '')}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  maxLength={18}
                  inputMode="decimal"
                  autoComplete="off"
                  value={value}
                  onChange={(e) => change(e.target.value)}
                />
              )}
            </label>
          )
        })}
      </div>
      <div className="sp-review">
        {problem ? (
          <p role="alert">{problem}</p>
        ) : (
          <p>
            <b>
              {canSimulate
                ? side + ' simulation'
                : role === 'Touch study'
                  ? 'Touch study only'
                  : side + ' ' + role.toLowerCase() + ' only'}
            </b>
            {' · '}
            {canSimulate
              ? 'Signals use completed bars. Fills use the next available open and your test settings.'
              : role === 'Touch study'
                ? 'The scan identifies observed touches. There is no matching ' +
                  (preset.long?.entry ? 'exit' : 'entry') +
                  ' or fill.'
                : 'Choose a matching ' + missing + ' above to simulate fills.'}
          </p>
        )}
        <div className="sp-actions">
          <button type="button" className="sp-primary" disabled={!code} onClick={() => load(code)}>
            Load draft
          </button>
          <button
            type="button"
            onClick={() => {
              update({})
              pair('')
              chooseSide(sides[0])
            }}
          >
            Reset inputs
          </button>
        </div>
        <small>
          Example inputs are editable. Loading replaces the draft. Undo restores it. Run test applies it.
        </small>
      </div>
      {code && (
        <pre aria-label="Generated script" tabIndex={0}>
          <code>{code}</code>
        </pre>
      )}
    </section>
  )
}

export default function StrategyPresets({
  load,
  close,
  interval,
}: {
  load: (value: string) => void
  close: () => void
  interval: string
}) {
  const [query, search] = useState('')
  const [group, filter] = useState('')
  const [kind, changeKind] = useState('')
  const [index, select] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const words = query.trim().split(/\s+/).map(normalize).filter(Boolean)
  const result = strategyPresets.filter((p) => {
    if (group && p.group !== group) return false
    if (kind && presetRole(p) !== kind) return false
    const content = normalize([p.title, p.summary, p.group, presetRole(p), ...presetSides(p)].join(' '))
    return words.every((w) => content.includes(w))
  })
  const key = normalize(query)
  if (key) {
    const rank = (p: Preset) =>
      normalize(p.title) === key
        ? 0
        : normalize(p.title).startsWith(key)
          ? 1
          : normalize(p.title).includes(key)
            ? 2
            : 3
    result.sort((a, b) => rank(a) - rank(b))
  }
  const current = result[index]
  function reset() {
    select(0)
    if (list.current) list.current.scrollTop = 0
  }
  function jump(next: number) {
    list.current?.querySelectorAll('button')[Math.max(0, Math.min(result.length - 1, next))]?.focus()
  }
  return (
    <Dialog title="Strategy presets" wide close={close}>
      <div className="sp-presets">
        <div className="sp-search">
          <input
            aria-label="Search strategy presets"
            data-focus
            placeholder="Find by name or rule"
            value={query}
            maxLength={80}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'Enter') {
                e.preventDefault()
                jump(index)
              }
            }}
          />
          <select
            aria-label="Preset category"
            value={group}
            onChange={(e) => {
              filter(e.target.value)
              reset()
            }}
          >
            <option value="">All categories</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select
            aria-label="Preset type"
            value={kind}
            onChange={(e) => {
              changeKind(e.target.value)
              reset()
            }}
          >
            <option value="">All types</option>
            {['Strategy', 'Entry', 'Exit', 'Touch study'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <span role="status">
            {result.length} of {strategyPresets.length}
          </span>
        </div>
        {current ? (
          <div className="sp-body">
            <div className="sp-list" ref={list} role="group" aria-label="Matching presets">
              {result.map((p, i) => (
                <button
                  type="button"
                  key={p.title}
                  aria-pressed={index === i}
                  tabIndex={i === index ? 0 : -1}
                  aria-label={p.title}
                  onClick={() => select(i)}
                  onFocus={() => select(i)}
                  onKeyDown={(e) => {
                    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
                    e.preventDefault()
                    if (e.key === 'Home') jump(0)
                    if (e.key === 'End') jump(result.length - 1)
                    if (e.key === 'ArrowUp') jump(i - 1)
                    if (e.key === 'ArrowDown') jump(i + 1)
                  }}
                >
                  <span>{p.title}</span>
                  <small>
                    {presetSides(p).join(' / ')} · {presetRole(p)}
                  </small>
                </button>
              ))}
            </div>
            <PresetEditor key={current.title} preset={current} load={load} interval={interval} />
          </div>
        ) : (
          <div className="sp-empty">
            <p>No matching presets. Try a shorter name or a different type.</p>
            <button
              onClick={() => {
                search('')
                filter('')
                changeKind('')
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
