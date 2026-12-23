import { useState } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, SlidersHorizontal, X } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { ColumnLibrary } from '../components/ColumnLibrary.tsx'
import { useStored } from '../lib/store.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { daysToExpiry, expirationTime } from './payoff.ts'
import { dateLabel } from './display.ts'
import { channelNumbers, color, isSendColumn, sendColumn, sendLabels } from './contractLinks.ts'
import {
  builtins,
  customSlots,
  isCustom,
  layouts,
  maxMetrics,
  metricKeys,
  namedDefaults,
  readChainSets,
  metrics,
  strikeLabel,
  strikeWindows,
  columnLabels,
  type CustomColumn,
  type Settings,
  type Slot,
  type StrikeWindow,
  type View,
} from './chainLayout.ts'

type LayoutProps = { settings: Settings; onChange: (settings: Settings) => void }
function ColumnEditor({ settings, onChange, close }: LayoutProps & { close: () => void }) {
  const [sets, setSets] = useState(settings.sets)
  const [custom, save, failed] = useStored('options.column-sets', readChainSets)
  const [slot, choose] = useState<Slot>(isCustom(settings.view) ? settings.view : 'Custom 1')
  const picked = sets[slot]
  const update = (columns: CustomColumn[]) => setSets({ ...sets, [slot]: columns })
  const drop = (metric: CustomColumn) => update(picked.filter((m) => m !== metric))
  const count = picked.filter((m) => !isSendColumn(m)).length
  const move = (index: number, step: number) => {
    const columns = [...picked]
    columns.splice(index + step, 0, ...columns.splice(index, 1))
    update(columns)
  }
  const empty = customSlots.find((s) => !sets[s].length)
  return (
    <Dialog title="Customize option columns" close={close} wide>
      <div className="oc-dialog">
        <div className="oc-tools">
          <label>
            Layout
            <select
              aria-label="Custom layout"
              value={slot}
              onChange={(e) => choose(e.target.value as Slot)}
            >
              {customSlots.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Copy columns from
            <select
              aria-label="Copy columns from"
              value=""
              onChange={(e) => update([...layouts[e.target.value as keyof typeof layouts]])}
            >
              <option value="" disabled>
                Preset…
              </option>
              {builtins.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <ColumnLibrary
          key={slot}
          columns={picked}
          defaults={namedDefaults}
          custom={custom}
          apply={update}
          save={save}
          failed={failed}
          hint={
            'Apply a set to ' +
            slot +
            '. ' +
            (ephemeral ? 'Named sets last for this page.' : 'Named sets are saved in this browser.')
          }
        />
        <div className="oc-editor">
          <div>
            <h3>Available columns</h3>
            <div className="oc-metrics">
              {metricKeys.map((m) => (
                <label key={m}>
                  <input
                    type="checkbox"
                    checked={picked.includes(m)}
                    disabled={!picked.includes(m) && count >= maxMetrics}
                    onChange={(e) => (e.target.checked ? update([...picked, m]) : drop(m))}
                  />
                  {metrics[m][1]}
                </label>
              ))}
            </div>
            <h3 className="oc-links-title">Send to · Option links</h3>
            <div className="oc-link-choices">
              {channelNumbers.map((n) => {
                const key = sendColumn(n)
                return (
                  <label key={key} title={sendLabels[key][1]}>
                    <input
                      type="checkbox"
                      aria-label={sendLabels[key][1]}
                      checked={picked.includes(key)}
                      onChange={(e) => (e.target.checked ? update([...picked, key]) : drop(key))}
                    />
                    <b style={{ color: color(n) }}>{n}</b>
                  </label>
                )
              })}
            </div>
            <p>
              Link an exact contract to a numbered quote and payoff view. This leaves simulated legs
              untouched.
            </p>
          </div>
          <div>
            <h3>
              Call columns · {count} / {maxMetrics} metrics · {picked.length - count} links
            </h3>
            {picked.map((m, i) => (
              <div className="oc-chosen" key={m}>
                <b title={columnLabels[m][1]}>{columnLabels[m][0]}</b>
                <IconButton
                  label={'Move ' + columnLabels[m][0] + ' up'}
                  disabled={!i}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={14} />
                </IconButton>
                <IconButton
                  label={'Move ' + columnLabels[m][0] + ' down'}
                  disabled={i === picked.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={14} />
                </IconButton>
                <IconButton label={'Remove ' + columnLabels[m][0]} onClick={() => drop(m)}>
                  <X size={14} />
                </IconButton>
              </div>
            ))}
            <div className="oc-fixed">Bid · Ask · Strike</div>
            <p>
              Puts mirror calls. Bid and ask stay next to the strike. Scroll sideways on narrow screens.
            </p>
            {empty && <p role="alert">Choose at least one column in {empty}.</p>}
          </div>
        </div>
        <div className="oc-actions">
          <button onClick={close}>Cancel</button>
          <button
            className="action"
            disabled={!!empty}
            onClick={() => {
              onChange({ view: slot, sets })
              close()
            }}
          >
            Apply columns
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export function ColumnControls({ settings, onChange }: LayoutProps) {
  const [editing, edit] = useState(false)
  return (
    <div className="oc-layout">
      <select
        aria-label="Option columns"
        value={settings.view}
        onChange={(e) => onChange({ ...settings, view: e.target.value as View })}
      >
        {builtins.map((s) => (
          <option key={s}>{s}</option>
        ))}
        <optgroup label="Saved layouts">
          {customSlots.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </optgroup>
      </select>
      <button
        className="op-icon"
        aria-label="Customize option columns"
        title="Customize option columns"
        onClick={() => edit(true)}
      >
        <SlidersHorizontal size={14} />
      </button>
      {editing && <ColumnEditor settings={settings} onChange={onChange} close={() => edit(false)} />}
    </div>
  )
}

type StrikeProps = { range: StrikeWindow; onChange: (next: StrikeWindow) => void }
function StrikeEditor({ range, onChange, close }: StrikeProps & { close: () => void }) {
  const [kind, choose] = useState(range.kind)
  const [text, type] = useState(String(range.value || 30))
  const max = kind === 'count' ? 4000 : kind === 'sigma' ? 10 : 1000
  const value = Number(text)
  const valid = value > 0 && value <= max && (kind !== 'count' || Number.isInteger(value))
  return (
    <Dialog title="Strike range" close={close}>
      <form
        className="oc-dialog"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) {
            onChange({ kind, value })
            close()
          }
        }}
      >
        <div className="oc-tools">
          <label>
            Display strikes by
            <select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as StrikeWindow['kind']
                choose(next)
                type(next === 'count' ? '30' : next === 'sigma' ? '1' : '10')
              }}
            >
              <option value="count">Count</option>
              <option value="percent">Percent from spot</option>
              <option value="sigma">Standard deviation</option>
            </select>
          </label>
          <label>
            {kind === 'count' ? 'Strike count' : kind === 'percent' ? 'Range ± %' : 'Range ± σ'}
            <input
              type="number"
              aria-label="Strike range value"
              step={kind === 'count' ? 1 : 'any'}
              data-focus
              min={kind === 'count' ? 1 : 0}
              max={max}
              value={text}
              onChange={(e) => type(e.target.value)}
            />
          </label>
        </div>
        <p>
          {kind === 'sigma'
            ? 'Estimated move from spot using annual ATM IV and the remaining time to the assumed close. No fallback IV.'
            : kind === 'percent'
              ? 'Include listed strikes within this percentage on either side of the underlying price.'
              : 'Center the count on the nearest listed strike.'}
        </p>
        {!valid && (
          <p role="alert">
            Choose a positive {kind === 'count' ? 'whole number' : 'value'} up to {max}.
          </p>
        )}
        <div className="oc-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="action" disabled={!valid}>
            Apply range
          </button>
        </div>
      </form>
    </Dialog>
  )
}
export function StrikeControls({ range, onChange }: StrikeProps) {
  const [editing, edit] = useState(false)
  const valueOf = (w: StrikeWindow) => (w.kind === 'count' ? String(w.value) : strikeLabel(w))
  const selected = strikeLabel(range)
  const options = strikeWindows.some((w) => strikeLabel(w) === selected)
    ? strikeWindows
    : [...strikeWindows, range]
  return (
    <>
      <select
        className="oc-strikes"
        aria-label="Strikes shown"
        title={selected}
        value={valueOf(range)}
        onChange={(e) => {
          const next = options.find((w) => valueOf(w) === e.target.value)
          if (next) onChange(next)
          else edit(true)
        }}
      >
        {options.map((w) => (
          <option value={valueOf(w)} key={strikeLabel(w)}>
            {strikeLabel(w)}
          </option>
        ))}
        <option value="custom">Custom…</option>
      </select>
      {editing && <StrikeEditor range={range} onChange={onChange} close={() => edit(false)} />}
    </>
  )
}

export function DateFinder({
  dates,
  active,
  asOf,
  pick,
}: {
  dates: string[]
  active: string
  asOf: number
  pick: (date: string) => void
}) {
  const [open, show] = useState(false)
  const [month, setMonth] = useState('')
  const [dte, setDte] = useState('all')
  const available = open ? dates.filter((d) => expirationTime(d) > asOf) : []
  const months = [...new Set(available.map((d) => d.slice(0, 7)))]
  const matches = available.filter(
    (d) =>
      d.startsWith(month) &&
      (dte === 'all' ||
        (dte === 'later' ? daysToExpiry(d, asOf) > 90 : daysToExpiry(d, asOf) <= Number(dte))),
  )
  return (
    <>
      <button
        className="op-icon oc-calendar"
        aria-label="Find expiration"
        title="Find an expiration by month or days remaining"
        disabled={!dates.length}
        onClick={() => {
          setMonth('')
          setDte('all')
          show(true)
        }}
      >
        <CalendarDays size={14} />
      </button>
      {open && (
        <Dialog title="Find expiration" close={() => show(false)}>
          <div className="oc-dialog">
            <div className="oc-tools">
              <label>
                Expiration month
                <select value={month} onChange={(e) => setMonth(e.target.value)}>
                  <option value="">All months</option>
                  {months.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label>
                Days to expiration
                <select value={dte} onChange={(e) => setDte(e.target.value)}>
                  <option value="all">All dates</option>
                  <option value="0">Today</option>
                  {[7, 30, 60, 90].map((n) => (
                    <option key={n} value={n}>
                      Within {n} days
                    </option>
                  ))}
                  <option value="later">Over 90 days</option>
                </select>
              </label>
            </div>
            <div className="oc-dates">
              {matches.map((d) => (
                <button
                  key={d}
                  aria-pressed={d === active}
                  onClick={() => {
                    show(false)
                    pick(d)
                  }}
                >
                  {dateLabel(d)} <span>{daysToExpiry(d, asOf)} DTE</span>
                </button>
              ))}
            </div>
            {!matches.length && <p role="status">No open expirations match these filters.</p>}
          </div>
        </Dialog>
      )}
    </>
  )
}
