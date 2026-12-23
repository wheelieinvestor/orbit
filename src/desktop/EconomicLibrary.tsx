import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from '../components/Core.tsx'
import {
  economicFileBytes,
  findSeries,
  mergeEconomicSeries,
  parseEconomicCsv,
  type LocalSeries,
} from './economicLibrary.ts'
import { EconomicSeriesLab } from './EconomicSeriesLab.tsx'
import './economicLibrary.css'

function Review({
  incoming,
  existing,
  accept,
  close,
}: {
  incoming: LocalSeries[]
  existing: LocalSeries[]
  accept: (updated: LocalSeries[], ids: string[]) => void
  close: () => void
}) {
  const [draft, edit] = useState(incoming)
  const [skip, omit] = useState<string[]>([])
  const [replace, confirm] = useState(false)
  const [error, report] = useState('')
  const selected = draft.filter((s) => !skip.includes(s.id))
  const conflicts = selected.filter((s) => existing.some((current) => current.id === s.id))
  const counts = useMemo(
    () => incoming.map((s) => s.rows.filter((r) => r.value !== null).length),
    [incoming],
  )
  const save = () => {
    try {
      accept(
        mergeEconomicSeries(existing, selected, replace),
        selected.map((s) => s.id),
      )
    } catch (e) {
      report(e instanceof Error ? e.message : 'Check the series labels and units.')
    }
  }
  return (
    <Dialog title="Review local series" wide close={close}>
      <section className="ed-root el-review">
        <p>
          Select the columns to add. Verify names, measurement units and categories. These observations
          stay in this view and clear when you leave Economic Data.
        </p>
        {draft.map((item, i) => {
          const blocked = skip.includes(item.id)
          const field = (key: 'name' | 'unit' | 'category', label: string, max: number) => (
            <label>
              {label}
              <input
                disabled={blocked}
                aria-label={label + ' for ' + item.id}
                value={item[key]}
                maxLength={max}
                onChange={(e) =>
                  edit(draft.map((r) => (r.id === item.id ? { ...r, [key]: e.target.value } : r)))
                }
              />
            </label>
          )
          return (
            <div className="ed-tools" key={item.id}>
              <div>
                <label>
                  <input
                    data-focus={i === 0 ? '' : undefined}
                    aria-label={'Include ' + item.id}
                    type="checkbox"
                    checked={!blocked}
                    onChange={() => {
                      omit(blocked ? skip.filter((id) => id !== item.id) : [...skip, item.id])
                      confirm(false)
                    }}
                  />
                  <strong>{item.id}</strong>
                </label>
                <small>
                  <time>{item.rows[0].date}</time> – <time>{item.rows.at(-1)!.date}</time>
                </small>
                <small>
                  {counts[i]} reported · {item.rows.length - counts[i]} missing
                </small>
              </div>
              {field('name', 'Name', 80)}
              {field('unit', 'Unit', 30)}
              {field('category', 'Category', 40)}
            </div>
          )
        })}
        {!!conflicts.length && (
          <label className="el-confirm">
            <input type="checkbox" checked={replace} onChange={(e) => confirm(e.target.checked)} />
            Replace the entire history and labels of {conflicts.map((s) => s.id).join(', ')}
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="ed-tools">
          <button onClick={close}>Cancel</button>
          <button
            className="el-action"
            disabled={!selected.length || (!replace && !!conflicts.length)}
            onClick={save}
          >
            Add series
          </button>
          <small>{selected.length} selected</small>
        </div>
      </section>
    </Dialog>
  )
}

function Catalog({
  all,
  a,
  b,
  main,
  compare,
  remove,
}: {
  all: LocalSeries[]
  a: string
  b: string
  main: (id: string) => void
  compare: (id: string) => void
  remove: (s: LocalSeries) => void
}) {
  const [query, search] = useState('')
  const [category, filter] = useState('')
  const categories = [...new Set(all.map((s) => s.category).filter(Boolean))].sort()
  const active = categories.includes(category) ? category : ''
  const found = findSeries(all, query, active)
  return (
    <section className="el-catalog" aria-label="Browse local series">
      <div className="ed-tools">
        <label>
          Search
          <input
            type="search"
            aria-label="Search local series"
            placeholder="Code, name or unit"
            maxLength={100}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          Category
          <select aria-label="Series category" value={active} onChange={(e) => filter(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <small role="status">
          {found.length} of {all.length} series
        </small>
      </div>
      <div className="el-list">
        {!found.length && <p>No matching local series.</p>}
        {found.map((s) => (
          <div key={s.id}>
            <strong>{s.id}</strong>
            <span>
              {s.name} · {s.unit || 'Unspecified units'} {s.category ? ' · ' + s.category : ''}
            </span>
            <div role="group" aria-label={'Actions for ' + s.id}>
              <button
                aria-label={'Use ' + s.id + ' as primary'}
                aria-pressed={s.id === a}
                onClick={() => main(s.id)}
              >
                Use A
              </button>
              <button
                aria-label={'Compare ' + s.id}
                aria-pressed={s.id === b}
                disabled={s.id === a}
                onClick={() => compare(s.id)}
              >
                Use B
              </button>
              <button aria-label={'Remove ' + s.id} onClick={() => remove(s)}>
                Remove
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function EconomicLibrary({ active }: { active: boolean }) {
  const [all, store] = useState<LocalSeries[]>([])
  const [a, primary] = useState('')
  const [b, compare] = useState('')
  const [browse, show] = useState(false)
  const [incoming, review] = useState<LocalSeries[] | null>(null)
  const [error, report] = useState('')
  const [busy, reading] = useState(false)
  const [removing, remove] = useState<LocalSeries | 'all' | null>(null)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  async function upload(file: File) {
    const token = ++request.current
    reading(true)
    report('')
    try {
      if (file.size > economicFileBytes) throw Error('Choose a CSV up to 4 MiB.')
      const bytes = await file.arrayBuffer()
      if (token !== request.current) return
      const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      review(parseEconomicCsv(csv))
    } catch (e) {
      if (token === request.current)
        report(
          e instanceof TypeError
            ? 'Use a UTF-8 CSV file.'
            : e instanceof Error
              ? e.message
              : 'Could not read this file.',
        )
    } finally {
      if (token === request.current) reading(false)
    }
  }
  const main = (id: string) => {
    if (id === b) compare(a)
    primary(id)
  }
  const label = (s: LocalSeries) => (s.name === s.id ? s.id : s.id + ' · ' + s.name)
  const first = all.find((s) => s.id === a)
  const second = all.find((s) => s.id === b)
  return (
    <div hidden={!active} className="el-library">
      {active && incoming && (
        <Review
          incoming={incoming}
          existing={all}
          close={() => review(null)}
          accept={(next, ids) => {
            primary(ids[0])
            compare(ids[1] ?? (first && first.id !== ids[0] ? first.id : ''))
            store(next)
            review(null)
          }}
        />
      )}
      {active && removing && (
        <Dialog title="Remove local data" close={() => remove(null)}>
          <div className="ed-root el-review">
            <p>
              Remove {removing === 'all' ? 'all local series' : removing.id} from this view? You will
              need the original CSV to restore it.
            </p>
            <div className="ed-tools">
              <button data-focus onClick={() => remove(null)}>
                Keep
              </button>
              <button
                onClick={() => {
                  const next = removing === 'all' ? [] : all.filter((s) => s.id !== removing.id)
                  const selected = next.find((s) => s.id === a) ?? next[0]
                  primary(selected?.id ?? '')
                  if (selected?.id === b || !next.some((s) => s.id === b)) compare('')
                  store(next)
                  remove(null)
                  if (!next.length) show(false)
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </Dialog>
      )}
      <div className="ed-tools">
        <label className="el-upload el-action">
          Import local CSV
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Import local CSV"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void upload(file)
            }}
          />
        </label>
        {first && (
          <>
            <button aria-expanded={browse} onClick={() => show(!browse)}>
              Browse library ({all.length})
            </button>
            <button onClick={() => remove('all')}>Clear library</button>
          </>
        )}
        {busy && <small role="status">Reading file…</small>}
        <span>Memory only · Leaving Economic Data clears this library</span>
      </div>
      {error && <p role="alert">{error}</p>}
      <details className="el-help" key={String(!!first)} open={!first}>
        <summary>CSV format and privacy</summary>
        <p>
          Use a local UTF-8 CSV you have reviewed. Files stay in this tab. Never import credentials or
          account details. The first column must be date or observation_date followed by unique series
          codes.
        </p>
        <code>observation_date,SERIES_A,SERIES_B</code>
        <p>
          Supply one row per YYYY-MM-DD date. Use decimal numbers, a blank, a dot or NA. You can add the
          name, unit and category during review. Use up to 24 series, 25,000 dates per file and 120,000
          cells in total. Each file can be up to 4 MiB.
        </p>
      </details>
      {first && (
        <>
          {browse && <Catalog all={all} a={a} b={b} main={main} compare={compare} remove={remove} />}
          <div className="ed-tools el-select">
            <label>
              A · Series
              <select aria-label="Primary local series" value={a} onChange={(e) => main(e.target.value)}>
                {all.map((s) => (
                  <option value={s.id} key={s.id}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              B · Compare
              <select
                aria-label="Compare local series"
                value={b}
                onChange={(e) => compare(e.target.value)}
              >
                <option value="">None</option>
                {all
                  .filter((s) => s.id !== a)
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {label(s)}
                    </option>
                  ))}
              </select>
            </label>
            {second && <button onClick={() => main(second.id)}>Swap A and B</button>}
          </div>
          <EconomicSeriesLab a={first} b={second} />
        </>
      )}
    </div>
  )
}
