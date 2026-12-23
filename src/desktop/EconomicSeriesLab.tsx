import { useMemo, useState } from 'react'
import type { LocalSeries } from './economicLibrary.ts'
import {
  alignments,
  defaultFormat,
  exportStudy,
  methods,
  periods,
  ranges,
  studySeries,
  transforms,
  type Format,
  type LocalStudy,
} from './economicStudy.ts'
import { EconomicSeriesPlot, observation } from './EconomicSeriesPlot.tsx'

const count = 20
function Results({ study }: { study: LocalStudy }) {
  const { rows, a, b, unitA, unitB, format: f } = study
  const [picked, choose] = useState('')
  const [failed, fail] = useState(false)
  const at = rows.findIndex((r) => r.key === picked)
  const pinned = at < 0 ? rows.length - 1 : at
  const pin = (i: number) => choose(rows[i].key)
  const page = Math.floor((rows.length - 1 - pinned) / count)
  const hi = rows.length - page * count
  const total = Math.ceil(rows.length / count)
  const current = rows[pinned]
  function download() {
    fail(false)
    try {
      const csv = exportStudy(study)
      if (!csv) return
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = 'orbit-local-series-' + study.from + '-' + study.through + '.csv'
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1500)
      }
    } catch {
      fail(true)
    }
  }
  const summaries = [
    { series: a, unit: unitA, value: current.primary },
    ...(b ? [{ series: b, unit: unitB, value: current.secondary }] : []),
  ]
  const counts = (sample: typeof current.primary) =>
    sample ? String(sample.count) + (sample.missing ? ' · ' + sample.missing + ' missing' : '') : '—'
  return (
    <div className="ed-body">
      <div className="ed-tools el-range">
        <strong>
          {study.from} – {study.through}
        </strong>
        <small>
          {rows.length.toLocaleString('en-US')} periods{' '}
          {b ? ' · ' + study.pairs.toLocaleString('en-US') + ' paired' : ''}
          {study.base ? ' · Base 100 at ' + study.base : ''}
        </small>
        <button onClick={download} disabled={!study.hasA && !study.hasB}>
          Export study CSV
        </button>
      </div>
      {failed && <p role="alert">Could not create the study download.</p>}
      {(!study.hasA || (b && !study.hasB)) && (
        <p role="status" className="ed-warning">
          No calculated values for{' '}
          {[!study.hasA && a.id, b && !study.hasB && b.id].filter(Boolean).join(' and ')}. Check the
          range, missing inputs and transform.
        </p>
      )}
      <div className="ed-chart el-chart">
        <EconomicSeriesPlot study={study} pinned={pinned} pin={pin} />
        <section className="el-snapshot" aria-label="Selected economic period">
          <h3>
            Selected <b>{current.label}</b>
          </h3>
          {summaries.map(({ series, unit, value }, i) => (
            <div key={series.id}>
              <strong>
                {i ? 'B' : 'A'} · {series.id}
              </strong>
              {series.name !== series.id && <small>{series.name}</small>}
              <b>
                {observation(value?.result)} {unit || 'units unspecified'}
              </b>
              {f.transform !== 'Level' && (
                <small>
                  Before transform · {observation(value?.value)} {series.unit}
                </small>
              )}
              {value ? (
                <small>
                  {value.count} reported · {value.missing} missing · Last row {value.date}
                </small>
              ) : (
                <small>No row for this period</small>
              )}
            </div>
          ))}
          <p>
            Hover to inspect. Click, tap or use the arrow keys to select. Home and End jump to either
            edge.
          </p>
        </section>
      </div>
      <p>
        {f.period === 'Original dates'
          ? 'Change uses the previous file row. A year ago requires the exact date.'
          : 'Calendar periods can be partial. Average and sum use reported values. End of period uses the final row, including blanks.'}{' '}
        No interpolation. Prior values can precede the displayed range. Reference dates can differ from
        release dates.
      </p>
      <section>
        <h3>
          Study values <small>Newest first</small>
          <div role="group" aria-label="Local observation pages">
            <button disabled={!page} onClick={() => pin(Math.min(rows.length - 1, pinned + count))}>
              Newer
            </button>
            <span>
              {page + 1} / {total}
            </span>
            <button disabled={page + 1 >= total} onClick={() => pin(Math.max(0, pinned - count))}>
              Older
            </button>
          </div>
        </h3>
        <div className="ed-scroll" tabIndex={0} role="region" aria-label="Local observation table">
          <table aria-label="Local study values">
            <thead>
              <tr>
                <th>Period</th>
                <th>
                  {a.id} · {unitA || 'A'}
                </th>
                {b && (
                  <th>
                    {b.id} · {unitB || 'B'}
                  </th>
                )}
                {f.period !== 'Original dates' && (
                  <>
                    <th>A reported</th>
                    {b && <th>B reported</th>}
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows
                .slice(Math.max(0, hi - count), hi)
                .reverse()
                .map((r) => (
                  <tr key={r.key} className={r.key === current.key ? 'ed-current' : ''}>
                    <td>
                      <button aria-pressed={r.key === current.key} onClick={() => choose(r.key)}>
                        {r.label}
                      </button>
                    </td>
                    <td>{observation(r.primary?.result)}</td>
                    {b && <td>{observation(r.secondary?.result)}</td>}
                    {f.period !== 'Original dates' && (
                      <>
                        <td>{counts(r.primary)}</td>
                        {b && <td>{counts(r.secondary)}</td>}
                      </>
                    )}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

export function EconomicSeriesLab({ a, b }: { a: LocalSeries; b?: LocalSeries }) {
  const [f, update] = useState<Format>(defaultFormat)
  function set(patch: Partial<Format>) {
    update((old) => ({
      ...old,
      ...patch,
      ...(patch.period === 'Original dates' && old.transform.startsWith('Annualized')
        ? { transform: 'Level' as const }
        : {}),
    }))
  }
  const result = useMemo(() => {
    try {
      return studySeries(a, b, f)
    } catch (e) {
      return e instanceof Error ? e.message : 'This study is unavailable.'
    }
  }, [a, b, f])
  return (
    <>
      <div className="ed-tools el-format">
        <label>
          Aggregation
          <select
            aria-label="Aggregation"
            value={f.period}
            onChange={(e) => set({ period: e.target.value as Format['period'] })}
          >
            {periods.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        {f.period !== 'Original dates' && (
          <label>
            Method
            <select
              aria-label="Method"
              value={f.method}
              onChange={(e) => set({ method: e.target.value as Format['method'] })}
            >
              {methods.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Transform
          <select
            aria-label="Transform"
            value={f.transform}
            onChange={(e) => set({ transform: e.target.value as Format['transform'] })}
          >
            {transforms.map((k) => (
              <option key={k} disabled={f.period === 'Original dates' && k.startsWith('Annualized')}>
                {k}
              </option>
            ))}
          </select>
        </label>
        {b && (
          <label>
            Alignment
            <select
              aria-label="Alignment"
              value={f.alignment}
              onChange={(e) => set({ alignment: e.target.value as Format['alignment'] })}
            >
              {alignments.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        )}
        <div role="group" aria-label="Local study range">
          {ranges.map((k) => (
            <button key={k} aria-pressed={k === f.range} onClick={() => set({ range: k })}>
              {k}
            </button>
          ))}
        </div>
        {f.range === 'Custom' && (
          <>
            <label>
              From
              <input
                type="date"
                aria-label="Study from"
                value={f.start}
                onChange={(e) => set({ start: e.target.value })}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                aria-label="Study through"
                value={f.end}
                onChange={(e) => set({ end: e.target.value })}
              />
            </label>
          </>
        )}
        <button onClick={() => update(defaultFormat)}>Reset format</button>
      </div>
      {typeof result === 'string' ? <p role="alert">{result}</p> : <Results study={result} />}
    </>
  )
}
