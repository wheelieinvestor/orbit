import { useState } from 'react'
import { Star } from 'lucide-react'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { searchStudies, studyFavorites, studyFromSearch, studyShortcut } from './studySearch.ts'
import {
  ids,
  studies,
  lower,
  maximum,
  secondaryRange,
  type Selection,
  type Indicator,
} from './indicators.ts'

const groups = ['Overlay', 'Momentum', 'Volatility', 'Volume'] as const

function NumberField({
  value,
  name,
  min = 2,
  max = 500,
  step = 1,
  save,
}: {
  value: number
  name: string
  min?: number
  max?: number
  step?: number
  save: (n: number) => void
}) {
  return (
    <input
      type="number"
      aria-label={name}
      title={name}
      inputMode={step === 1 ? 'numeric' : 'decimal'}
      min={min}
      max={max}
      step={step}
      defaultValue={value}
      key={value}
      onBlur={(e) => {
        const input = e.currentTarget
        if (input.validity.valid && Number.isFinite(input.valueAsNumber)) save(input.valueAsNumber)
        else input.value = String(value)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

export function StudyLibrary({
  selected,
  intraday,
  hasVolume,
  update,
}: {
  selected: Selection[]
  hasVolume: boolean
  intraday: boolean
  update: (next: Selection[]) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'All' | 'Added' | 'Favorites'>('All')
  const [groupFilter, setGroupFilter] = useState('')
  const shortcut = filter === 'All' && !groupFilter && studyShortcut(search)
  const [stars, setStars, failed] = useDeskValue('chart.study-favorites.v1', studyFavorites)
  const visible = searchStudies(search)
    .filter((id) => !groupFilter || studies[id].group === groupFilter)
    .filter(
      (id) =>
        filter === 'All' ||
        (filter === 'Added' ? selected.some((s) => s.id === id) : stars.includes(id)),
    )
  const overlays = selected.filter((s) => !lower(s.id)).length
  const lowerCount = selected.length - overlays
  // Keep the highest-ranked match first even when its study group would
  // normally follow a different group containing only partial matches.
  const firstGroup = search.trim() && visible.length ? studies[visible[0]].group : undefined
  const resultGroups = firstGroup ? [firstGroup, ...groups.filter((g) => g !== firstGroup)] : groups
  function entry(id: Indicator) {
    const item = studies[id]
    const preset = studyFromSearch(id, search)
    const active = selected.find((s) => s.id === id)
    const full = (lower(id) ? lowerCount : overlays) >= maximum(id)
    const missing = item.volume && !hasVolume
    const wrongInterval = item.session === 'intraday' && !intraday
    const disabled = !active && (full || missing || wrongInterval)
    const starred = stars.includes(id)
    const reason = wrongInterval
      ? 'Intraday only'
      : missing
        ? 'Needs volume'
        : !active && full
          ? 'Full'
          : ''
    const patch = (change: Partial<Selection>) =>
      update(selected.map((s) => (s.id === id ? { ...s, ...change } : s)))
    return (
      <div key={id} className="ct-extra-study">
        <div className="ct-chart-study">
          <label
            title={
              disabled
                ? wrongInterval
                  ? 'Intraday bars only'
                  : missing
                    ? 'Requires volume'
                    : 'Remove another ' + (lower(id) ? 'lower study' : 'overlay') + ' first'
                : item.name
            }
          >
            <input
              type="checkbox"
              disabled={disabled}
              checked={!!active}
              onChange={() =>
                update(active ? selected.filter((s) => s.id !== id) : [...selected, preset])
              }
            />
            <i style={{ background: active?.stroke?.color ?? item.color }} />
            {item.name}
          </label>
          {!active && reason ? (
            <small className="ct-study-reason">{reason}</small>
          ) : (
            item.period > 0 &&
            (active ? (
              <NumberField
                value={active.period}
                max={item.secondary === 'slow' ? active.factor - 1 : 500}
                name={item.short + (item.secondary === 'slow' ? ' Fast period' : ' period')}
                save={(period) => patch({ period })}
              />
            ) : (
              <small>
                {item.period}
                {item.secondary === 'slow' ? '/' + item.factor : ''}
                {id === 'regChannel' ? '/' + preset.factor + '%' : ''}
              </small>
            ))
          )}
          <button
            type="button"
            className="ct-study-star"
            title={starred ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={starred}
            aria-label={'Favorite ' + item.name}
            onClick={() =>
              setStars((previous) =>
                previous.includes(id) ? previous.filter((s) => s !== id) : [...previous, id],
              )
            }
          >
            <Star size={14} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </div>
        {active && reason && <p className="ct-chart-fineprint">Unavailable here · {reason}</p>}
        {active?.hidden && <p className="ct-chart-fineprint">Hidden in Edit plots.</p>}
        {active && item.note && <p className="ct-chart-fineprint">{item.note}</p>}
        {active && item.event && id !== 'impulse' && (
          <p className="ct-chart-fineprint">
            Upward crosses plot above zero. Downward crosses plot below. The latest bar can still change.
          </p>
        )}
        {active && item.factor && (
          <div className="ct-chart-study ct-extra-multiplier">
            <span>
              {item.factorLabel ??
                (id === 'bb' || id === 'bandwidth' || id === 'percentB' || id === 'vwapBands'
                  ? 'Standard deviations'
                  : 'ATR multiplier')}
            </span>
            <NumberField
              value={active.factor}
              {...secondaryRange(item.secondary, active.period)}
              name={item.short + ' ' + (item.factorLabel ?? 'multiplier')}
              save={(factor) => patch({ factor })}
            />
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="ct-study-library">
      <div className="ct-study-search">
        <div className="ct-chart-title" aria-live="polite">
          {visible.length === ids.length
            ? 'Study library · ' + ids.length
            : visible.length + ' of ' + ids.length}
          {' · '}
          {overlays}/8 upper · {lowerCount}/3 lower
        </div>
        <input
          type="search"
          placeholder="Find a study or category"
          aria-label="Search study library"
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="ct-study-filter" role="group" aria-label="Study filters">
          {(['All', 'Added', 'Favorites'] as const).map((key) => (
            <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {key}
            </button>
          ))}
          <select
            aria-label="Study category"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
          >
            <option value="">All groups</option>
            {groups.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {failed && <p className="ct-chart-fineprint">Couldn’t save favorites on this device.</p>}
      {shortcut && (
        <p className="ct-chart-fineprint" role="status">
          {shortcut}
        </p>
      )}
      {!visible.length && !shortcut && (
        <p className="ct-chart-fineprint" role="status">
          {filter === 'Favorites' && !stars.length
            ? 'Select All and star a study to keep it here.'
            : filter === 'Added' && !selected.length
              ? 'Select All to add a library study.'
              : 'No matches. Try a shorter search or change your filters.'}
        </p>
      )}
      {resultGroups.map((group) => {
        const matches = visible.filter((id) => studies[id].group === group)
        return matches.length ? (
          <div key={group}>
            <div className="ct-chart-title">
              {group === 'Overlay' ? 'Price overlays' : group + ' · Lower pane'} · {matches.length}
            </div>
            {matches.map(entry)}
          </div>
        ) : null
      })}
      <p className="ct-chart-fineprint">
        Choose up to eight overlays and three lower studies. Set lengths from 2 to 500 bars. Expand a
        short chart to see lower plots. A dash indicates missing history or data.
      </p>
    </div>
  )
}
