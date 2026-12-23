import { Fragment, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Columns3,
  FolderTree,
  Wallet,
} from 'lucide-react'
import type { Quote } from '../../shared/model.ts'
import type { PaperControls } from './index.ts'
import { markBook, sessionProfit } from './engine.ts'
import { price, signed, valid } from '../lib/format.ts'
import { read, write } from '../lib/store.ts'
import {
  basicColumns,
  validPositionColumns,
  columnTips,
  positionCell,
  positionHead,
  readPositionColumns,
} from './positionColumns.ts'
import { PositionColumnsDialog } from './PositionColumnsDialog.tsx'
import { PositionGroupsDialog } from './PositionGroupsDialog.tsx'
import { SymbolActions } from './SymbolActions.tsx'
import { completedSession } from '../../shared/sessions.ts'
import {
  aggregate,
  comparePositions,
  groupedPositions,
  readGroups,
  type DisplayPosition,
  type Groups,
  type SortColumn,
} from './positionGroups.ts'
import { exposure } from '../tools/risk.ts'
import { BetaControls, useBeta } from '../tools/useBeta.tsx'
import { useIndustries } from '../discovery/useIndustries.ts'
import IndustryDialog from '../discovery/IndustryDialog.tsx'
import './positionStatement.css'

type Props = {
  controls: PaperControls
  quotes: Map<string, Quote>
  onSelect: (s: string) => void
  monitor: boolean
}
type Field = Exclude<SortColumn, 'symbol'>
function label(column: Field, benchmark: string) {
  return column === 'beta' ? 'Beta' : column === 'shares' ? benchmark + ' shares' : positionHead[column]
}
function cell(column: Field, value: number | null) {
  if (column === 'beta') return { text: price(value), className: '' }
  if (column === 'shares') return { text: signed(value), className: '' }
  return positionCell(column, value)
}
function LastTick({ value, highlight }: { value: number | null; highlight: boolean }) {
  const prior = useRef(value)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const previous = prior.current
    prior.current = value
    if (
      !highlight ||
      !valid(previous) ||
      !valid(value) ||
      previous === value ||
      !ref.current?.animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const animation = ref.current.animate(
      [{ color: value > previous ? 'var(--up)' : 'var(--down)' }, {}],
      { duration: 1200 },
    )
    return () => animation.cancel()
  }, [value, highlight])
  return <span ref={ref}>{positionCell('last', value).text}</span>
}
function Totals({ columns, rows }: { columns: Field[]; rows: DisplayPosition[] }) {
  return (
    <>
      {columns.map((key) => {
        const v = cell(key, aggregate(rows, key))
        return (
          <td key={key} className={v.className}>
            {v.text}
          </td>
        )
      })}
    </>
  )
}
export default function PositionStatement(props: Props) {
  const { book, asOf } = props.controls
  const open = book.positions.filter((p) => p.quantity > 0)
  // A changed session or set of names invalidates an in-flight history plan.
  const key = props.monitor
    ? [book.source, completedSession(asOf), ...open.map((p) => p.symbol).sort()].join('|')
    : 'compact-' + book.source
  return <Positions {...props} key={key} />
}
function Positions({ controls, quotes, onSelect, monitor }: Props) {
  const { book, asOf, available } = controls
  const [ticker, setTicker] = useState('')
  const [expanded, expand] = useState(false)
  const [sort, setSort] = useState<{ key: SortColumn; asc: boolean } | null>(null)
  const [closed, collapse] = useState<string[]>([])
  const columnKey = (monitor ? 'paper.columns.' : 'paper.compact-columns.') + book.source
  const groupKey = 'paper.groups.' + book.source
  const [columns, changeColumns] = useState(() =>
    read(
      columnKey,
      monitor ? readPositionColumns : (data) => (validPositionColumns(data) ? data : basicColumns),
    ),
  )
  const [settings, setGroups] = useState(() => (monitor ? read(groupKey, readGroups) : readGroups(null)))
  const [choosing, choose] = useState<'columns' | 'groups' | 'industry' | null>(null)
  const labels = useIndustries(book.source)
  const [lost, problem] = useState('')
  const [weight, showWeight] = useState(false)
  function saveGroups(next: Groups) {
    const clean = readGroups(next)
    setGroups(clean)
    problem(write(groupKey, clean) ? '' : 'Group settings could not be saved.')
    collapse([])
    choose(null)
  }
  const marks = markBook(book, quotes)
  const day = sessionProfit(book, quotes, asOf)
  const open = marks.positions
    .filter((p) => p.quantity > 0)
    .map((p) => ({ ...p, day: day.get(p.symbol) ?? null }))
  const query = ticker.trim().toUpperCase()
  const rows = weight
    ? exposure(
        open.map((p) => ({ ...p, type: 'EQUITY', openPnl: p.unrealized, dayPnl: p.day })),
        0,
      ).rows
    : []
  const beta = useBeta(rows, book.source, asOf, !available)
  const weights = new Map(beta.result?.details.map((d) => [d.symbol, d]))
  const positions: DisplayPosition[] = open
    .filter((p) => p.symbol.includes(query))
    .map((p) => {
      const model = weights.get(p.symbol)
      return {
        ...p,
        beta: available ? (model?.beta ?? null) : null,
        shares: available ? (model?.shares ?? null) : null,
        n: model?.n ?? 0,
        reason: !available ? 'Waiting for quotes' : (model?.reason ?? 'Mark unavailable'),
      }
    })
  const fields: Field[] = weight ? ['beta', 'shares', ...columns] : columns
  const headers: SortColumn[] = ['symbol', ...fields]
  if (sort) positions.sort((a, b) => comparePositions(a, b, sort.key, sort.asc))
  const groups = groupedPositions(positions, settings, labels)
  const grouped = settings.mode !== 'none'
  const collapsed = groups.every(([name]) => closed.includes(name))
  function toggle() {
    if (weight) {
      if (beta.running) beta.cancel()
      beta.reset()
      if (sort?.key === 'beta' || sort?.key === 'shares') setSort(null)
    }
    showWeight(!weight)
  }
  return (
    <>
      {monitor && (
        <div className="paper-activity position-activity" data-expanded={expanded}>
          <button
            type="button"
            className="paper-expand"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}Filters
            {query ? ' · ' + query : ''}
          </button>
          <input
            type="search"
            aria-label="Filter paper symbols"
            value={ticker}
            placeholder="Filter symbols"
            maxLength={20}
            onChange={(e) => setTicker(e.target.value)}
          />
          <select
            aria-label="Group paper positions"
            value={settings.mode}
            onChange={(e) => saveGroups({ ...settings, mode: e.target.value as Groups['mode'] })}
          >
            <option value="none">No grouping</option>
            <option value="category">Market category</option>
            <option value="sector">Sector</option>
            <option value="industry">Industry</option>
            <option value="custom">My groups</option>
          </select>
          {(settings.mode === 'sector' || settings.mode === 'industry') && (
            <button className="subtle" onClick={() => choose('industry')}>
              Industries
            </button>
          )}
          <button
            className="subtle paper-choose-columns"
            aria-label="Manage position groups"
            onClick={() => choose('groups')}
          >
            <FolderTree size={14} />
            Groups
          </button>
          {grouped && groups.length > 0 && (
            <button className="subtle" onClick={() => collapse(collapsed ? [] : groups.map(([n]) => n))}>
              {collapsed ? 'Expand groups' : 'Collapse groups'}
            </button>
          )}
          <button
            type="button"
            className="subtle paper-choose-columns"
            aria-label="Customize paper position columns"
            onClick={() => choose('columns')}
          >
            <Columns3 size={14} />
            Columns
          </button>
          <button type="button" className="subtle" aria-pressed={weight} onClick={toggle}>
            Beta weighting
          </button>
          {lost && <span role="alert">{lost}</span>}
          <span>{positions.length} shown</span>
        </div>
      )}
      {weight && (
        <section className="position-beta" aria-label="Beta weighting controls">
          <BetaControls state={beta} />
          <p>
            {beta.result && available
              ? 'Through ' +
                beta.snapshot?.dates.at(-1) +
                ' · ' +
                beta.result.covered +
                '/' +
                open.length +
                ' paper holdings · '
              : ''}
            {available
              ? 'Estimated benchmark shares from completed daily returns. Loads the whole share book, up to 29 other symbols. Totals use filtered rows.'
              : 'Waiting for a market snapshot.'}{' '}
            {book.source === 'demo' ? 'Simulated prices.' : ''}
          </p>
        </section>
      )}
      {!monitor && lost && <span role="alert">{lost}</span>}
      <div className="ledger-scroll position-scroll">
        <table
          className="ledger position-table"
          aria-label={monitor ? 'Paper position statement' : 'Paper shares'}
        >
          <thead>
            <tr>
              {headers.map((key) => {
                const name = key === 'symbol' ? 'Symbol' : label(key, beta.benchmark)
                return (
                  <th
                    key={key}
                    aria-sort={sort?.key === key ? (sort.asc ? 'ascending' : 'descending') : undefined}
                  >
                    {monitor ? (
                      <button
                        className="paper-sort"
                        aria-label={'Sort paper ' + name}
                        onClick={() =>
                          setSort(
                            sort?.key === key
                              ? sort.asc
                                ? { key, asc: false }
                                : null
                              : { key, asc: true },
                          )
                        }
                      >
                        {name}
                        {sort?.key === key &&
                          (sort.asc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                      </button>
                    ) : key === 'symbol' ? (
                      <button
                        type="button"
                        className="paper-sort"
                        title="Customize paper position columns"
                        aria-label="Customize paper position columns"
                        onClick={() => choose('columns')}
                      >
                        <Columns3 size={13} />
                        {name}
                      </button>
                    ) : (
                      name
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map(([name, list]) => (
              <Fragment key={name}>
                {name && (
                  <tr className="paper-group">
                    <td>
                      <button
                        aria-expanded={!closed.includes(name)}
                        onClick={() =>
                          collapse((current) =>
                            current.includes(name)
                              ? current.filter((v) => v !== name)
                              : [...current, name],
                          )
                        }
                      >
                        {closed.includes(name) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        {name} · {list.length}
                      </button>
                    </td>
                    <Totals columns={fields} rows={list} />
                  </tr>
                )}
                {!closed.includes(name) &&
                  list.map((p) => (
                    <tr key={p.symbol}>
                      <td>
                        <button className="row-link" onClick={() => onSelect(p.symbol)}>
                          {p.symbol}
                        </button>
                        <SymbolActions
                          controls={controls}
                          symbol={p.symbol}
                          quote={quotes.get(p.symbol)}
                        />
                      </td>
                      {fields.map((k) => {
                        const v = cell(k, p[k])
                        const hint =
                          k === 'beta' || k === 'shares'
                            ? !beta.result
                              ? 'Select Calculate beta'
                              : p.reason || p.n + ' matched returns against ' + beta.benchmark
                            : columnTips[k]
                        return (
                          <td key={k} className={v.className} title={hint}>
                            {k === 'last' ? (
                              <LastTick value={p.last} highlight={settings.ticks} />
                            ) : (
                              v.text
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
          {(weight || grouped) && !!positions.length && (
            <tfoot>
              <tr>
                <td>
                  {query ? 'Filtered total' : 'Total'} · {positions.length}
                </td>
                <Totals columns={fields} rows={positions} />
              </tr>
            </tfoot>
          )}
        </table>
        {!positions.length && (
          <div className="empty-state">
            <Wallet size={17} />
            {open.length ? 'No positions match these filters' : 'No open paper positions'}
          </div>
        )}
      </div>
      {choosing === 'industry' && (
        <IndustryDialog
          key={book.source}
          source={book.source}
          symbols={positions.map((p) => p.symbol)}
          close={() => choose(null)}
        />
      )}
      {choosing === 'groups' && (
        <PositionGroupsDialog
          current={settings}
          symbols={open.map((p) => p.symbol)}
          apply={saveGroups}
          close={() => choose(null)}
        />
      )}
      {choosing === 'columns' && (
        <PositionColumnsDialog
          current={columns}
          source={book.source}
          compact={!monitor}
          close={() => choose(null)}
          apply={(next) => {
            changeColumns(next)
            setSort(null)
            problem(write(columnKey, next) ? '' : 'Column settings could not be saved.')
            choose(null)
          }}
        />
      )}
    </>
  )
}
