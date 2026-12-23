import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Bar } from '../../shared/model.ts'
import type { BarClock } from './chartSync.ts'
import { formatTime } from './studies.ts'
import { blockChoices, buildProfile, digitRuns, periodsFor, profileDigits, unitFor } from './profile.ts'

const palette = ['#7bd4ff', '#ebbe75', '#e594fe', '#6fe3a8', '#fb999d', '#bbbcff', '#f6f08b', '#8bdedb']
const ink = (index: number) => palette[index % palette.length]

export function ProfileView({
  bars,
  clock,
  expanded,
}: {
  bars: Bar[]
  clock: BarClock
  expanded: boolean
}) {
  const unit = unitFor(clock)
  const choices = blockChoices(clock)
  const [block, setBlock] = useState(choices.at(-1) ?? 0)
  const [size, rows] = useState(36)
  const [coverage, target] = useState(70)
  const [label, choose] = useState('')
  const [pinned, pin] = useState<number | null>(null)
  const [band, focus] = useState<number | null>(null)
  const ladder = useRef<HTMLDivElement>(null)
  const periods = useMemo(() => periodsFor(bars, clock, block), [bars, clock, block])
  const i = periods.findIndex((p) => p.label === label)
  const index = i < 0 ? periods.length - 1 : i
  const period = periods[index]
  const profile = useMemo(() => buildProfile(period, size, coverage), [period, size, coverage])
  const runs = useMemo(
    () => profile?.rows.map((r) => digitRuns(r.slots, period.groups, expanded)),
    [profile, period, expanded],
  )
  const selected = Math.min(pinned ?? period.groups.length - 1, period.groups.length - 1)
  // Bring the selected time and price into the ladder's own viewport without
  // moving the enclosing dialog or trapping touch scrolling on small screens.
  useLayoutEffect(() => {
    const element = ladder.current
    if (!element) return
    const marker = element.querySelector<HTMLElement>('.ca-pointer')
    if (marker) {
      const fixed = element.querySelector<HTMLElement>('.ca-header span')?.offsetWidth ?? 0
      const x = marker.offsetLeft + marker.offsetWidth / 2
      if (x < element.scrollLeft + fixed || x > element.scrollLeft + element.clientWidth - 12)
        element.scrollLeft = x - (element.clientWidth + fixed) / 2
    } else element.scrollLeft = 0
    const visible = element.querySelector<HTMLElement>(expanded ? '[data-hit]' : '[aria-pressed="true"]')
    if (
      visible &&
      (visible.offsetTop < element.scrollTop + 24 ||
        visible.offsetTop > element.scrollTop + element.clientHeight - 24)
    )
      element.scrollTop = visible.offsetTop - element.clientHeight / 2
  }, [block, expanded, period.label, selected, size])
  if (!profile || !runs) return <p role="status">No usable ranges in this period.</p>
  const { groups } = period
  const digits = profileDigits(profile.width)
  const amt = (v: number) => v.toFixed(digits)
  const range = (k: number) => {
    const r = profile.rows[k]
    return r.low === r.high ? amt(r.low) : amt(r.low) + '–' + amt(r.high)
  }
  const group = groups[selected]
  const intraday = typeof clock === 'number'
  const stamp = formatTime(group.bars[0].time, intraday)
  const unitText = clock === 'day' ? 'day' : clock === 'week' ? 'week' : block + 'm'
  const ordinal = group.ordinal
  const current = band !== null && profile.rows[band] ? band : profile.center
  const maxCells = expanded
    ? groups[groups.length - 1].ordinal
    : profile.rows[profile.center].slots.length
  const step = (n: number) => {
    choose(n === periods.length - 1 ? '' : periods[n].label)
    pin(null)
    focus(null)
  }
  return (
    <>
      <div className="eq-options ca-tools">
        <div>
          <button
            type="button"
            aria-label={'Previous ' + unit}
            disabled={index === 0}
            onClick={() => step(index - 1)}
          >
            <ChevronLeft size={14} />
          </button>
          <select
            aria-label={'Profile ' + unit}
            value={index}
            onChange={(e) => step(Number(e.target.value))}
          >
            {periods.map((p, n) => (
              <option key={p.label} value={n}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={'Next ' + unit}
            disabled={index === periods.length - 1}
            onClick={() => step(index + 1)}
          >
            <ChevronRight size={14} />
          </button>
        </div>
        {intraday && (
          <label>
            Interval
            <select
              value={block}
              aria-label="Profile interval"
              onChange={(e) => {
                setBlock(Number(e.target.value))
                pin(null)
              }}
            >
              {choices.map((v) => (
                <option key={v} value={v}>
                  {v}m
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Rows
          <select
            value={size}
            onChange={(e) => {
              rows(Number(e.target.value))
              focus(null)
            }}
          >
            {[12, 24, 36, 48, 72].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Playground
          <select value={coverage} onChange={(e) => target(Number(e.target.value))}>
            {[50, 68, 70, 80, 90, 100].map((n) => (
              <option key={n} value={n}>
                {n}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="eq-info ca-profile-info">
        <span>
          Monkey Bar <b>{range(profile.center)}</b>
        </span>
        <span>
          Playground{' '}
          <b>
            {amt(profile.rows[profile.first].low)}–{amt(profile.rows[profile.last].high)}
          </b>{' '}
          · {((profile.inside / profile.total) * 100).toFixed(1)}%
        </span>
        <span>
          <b>{groups.length}</b> {unitText} {groups.length === 1 ? 'interval' : 'intervals'}
        </span>
      </div>
      <div ref={ladder} className="ca-ladder" role="group" aria-label="Time price profile">
        <div
          className="ca-ranges"
          style={
            {
              '--ca-count': maxCells,
              '--ca-cursor': ordinal - 1,
              '--ca-fixed': Math.max(16, amt(profile.rows.at(-1)!.high).length + 8) + 'ch',
            } as CSSProperties
          }
        >
          {expanded && <aside aria-hidden="true" className="ca-pointer" />}
          <div className="ca-row ca-header">
            <span>
              <b>Band low</b>
              <i>Hits</i>
            </span>
            <span>{expanded ? 'Time order' : 'Occupied intervals'}</span>
          </div>
          {profile.rows
            .map((r, j) => {
              const hit = r.slots.includes(selected)
              const mb = j === profile.center
              const pg = j >= profile.first && j <= profile.last
              const marker = mb ? 'MB' : j === profile.last || j === profile.first ? 'PG' : ''
              return (
                <button
                  type="button"
                  className="ca-row"
                  key={j}
                  title={range(j)}
                  aria-label={
                    range(j) +
                    ' · ' +
                    r.slots.length +
                    (r.slots.length === 1 ? ' hit' : ' hits') +
                    (mb ? ' · Monkey Bar' : pg ? ' · Playground' : '')
                  }
                  data-area={mb ? 'mb' : pg ? 'pg' : undefined}
                  data-hit={hit || undefined}
                  aria-pressed={current === j}
                  tabIndex={current === j ? 0 : -1}
                  onFocus={() => focus(j)}
                  onClick={() => focus(j)}
                  onKeyDown={(e) => {
                    const item = e.currentTarget
                    const next =
                      e.key === 'ArrowDown'
                        ? item.nextElementSibling
                        : e.key === 'ArrowUp'
                          ? item.previousElementSibling
                          : e.key === 'Home'
                            ? item.parentElement?.querySelector('button.ca-row')
                            : e.key === 'End'
                              ? item.parentElement?.lastElementChild
                              : null
                    if (next?.tagName === 'BUTTON') {
                      e.preventDefault()
                      ;(next as HTMLButtonElement).focus()
                    }
                  }}
                >
                  <span className="ca-prices">
                    <em>{marker}</em>
                    <b>{amt(r.low)}</b>
                    <i>{r.slots.length}</i>
                  </span>
                  <span className={'ca-digits' + (expanded ? '' : ' ca-count')}>
                    {runs[j].map((run, n) => (
                      <span key={n} style={{ color: ink(run.color) }}>
                        {run.text}
                      </span>
                    ))}
                  </span>
                </button>
              )
            })
            .reverse()}
        </div>
      </div>
      <div className="eq-info">
        <span>
          Selected band <b>{range(current)}</b> · {profile.rows[current].slots.length} of {groups.length}{' '}
          intervals
        </span>
        <span>
          First <b>{formatTime(groups[0].bars[0].time, intraday)}</b>
        </span>
        <span>
          Last <b>{formatTime(groups.at(-1)!.bars.at(-1)!.time, intraday)}</b>
        </span>
      </div>
      <div className="eq-managed ca-slider">
        <span style={{ color: ink(Math.floor((ordinal - 1) / 10)) }}>
          #{ordinal} · {stamp}
        </span>
        <input
          aria-label="Inspect interval"
          type="range"
          min={1}
          max={groups.length}
          value={selected + 1}
          aria-valuetext={'Interval ' + ordinal + ', ' + stamp}
          onChange={(e) => pin(Number(e.target.value) - 1)}
        />
        <button type="button" onClick={() => pin(null)} disabled={pinned === null}>
          Latest
        </button>
      </div>
      <div className="eq-caption">
        <span>
          Each digit counts one interval reaching a band, estimated from loaded bar ranges. Color changes
          every ten. Blue ticks mark the inspected interval.
        </span>
        <span>One {unit} at a time · No trade or volume counts</span>
      </div>
    </>
  )
}
