import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, ArrowDown, Plus, Settings2, Star, X } from 'lucide-react'
import { companySymbol, type Comparison } from '../../shared/comparison.ts'
import type { Bar, DataResponse, Source } from '../../shared/model.ts'
import { Dialog, IconButton } from '../components/Core.tsx'
import { get, marketUrl } from '../lib/data.ts'
import { useStored } from '../lib/store.ts'
import { barDay, unitPrice } from '../lib/format.ts'
import { checkReport, reportDates } from '../compare/model.ts'
import { describeBars } from '../charts/describe.ts'
import {
  completeDays,
  condition,
  defaults,
  displayScore,
  grade,
  groupName,
  labels,
  limit,
  parseScores,
  phaseValues,
  points,
  technical,
  type Condition,
  type Criterion,
  type Point,
  type Scorecard,
  type Scores,
} from './phaseModel.ts'
import './scores.css'

type Props = { symbol: string; source: Source; onInspect: (s: string) => void; describe: boolean }
const noBars: Bar[] = []
const manual = {
  retry: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  staleTime: 120000,
}

function useSnapshot(symbol: string, source: Source, enabled: boolean, needRatios: boolean) {
  const url = marketUrl(source, 'bars', { symbol, interval: '1d', session: 'regular' })
  const history = useQuery({
    ...manual,
    queryKey: ['market', source, url],
    enabled,
    queryFn: async ({ signal }) => {
      const reply = await get<DataResponse<Bar[]>>(url, signal)
      if (reply.source !== source || !Array.isArray(reply.data) || !Number.isSafeInteger(reply.at))
        throw Error('Daily history unavailable.')
      return reply
    },
  })
  const report = marketUrl(source, 'comparison', { feed: 'ratios', symbols: symbol })
  const available = source !== 'public' && companySymbol(symbol) && needRatios
  const ratios = useQuery({
    ...manual,
    queryKey: ['comparison', source, report],
    enabled: enabled && available,
    queryFn: async ({ signal }) =>
      checkReport(await get<DataResponse<Comparison>>(report, signal), source, 'ratios', [symbol]),
  })
  const response = history.isError ? null : history.data
  const bars = useMemo(() => (response ? completeDays(response.data, response.at) : noBars), [response])
  const facts = available && !ratios.isError && ratios.data?.source === source ? ratios.data.data : null
  const dates = facts ? reportDates(facts) : null
  const row = dates?.groups.get(dates.preferred)?.get(symbol)
  return {
    bars,
    row,
    loading: history.isFetching || (available && ratios.isFetching),
    error: history.error?.message ?? (available ? ratios.error?.message : null),
    refresh: () => {
      void history.refetch({ cancelRefetch: false })
      if (available) void ratios.refetch({ cancelRefetch: false })
    },
  }
}

type Input = { mode: Condition['mode'] | 'off'; value: string; end: string }
const form = (c?: Condition): Input => ({
  mode: c?.mode ?? 'off',
  value: String(c?.value ?? ''),
  end: String(c?.end ?? ''),
})
function validate(input: Input) {
  if (input.mode === 'off') return undefined
  if (!input.value.trim() || (input.mode === 'inside' && !input.end.trim())) return null
  return condition({ mode: input.mode, value: Number(input.value), end: Number(input.end) }) ?? null
}
function CriterionEditor({
  label,
  input,
  set,
}: {
  label: string
  input: Input
  set: (c: Input) => void
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <select
        aria-label={label + ' rule'}
        value={input.mode}
        onChange={(e) => set({ ...input, mode: e.target.value as Input['mode'] })}
      >
        <option value="off">Off</option>
        <option value="above">Above</option>
        <option value="below">Below</option>
        <option value="inside">In range</option>
      </select>
      {input.mode !== 'off' && (
        <input
          type="number"
          step="any"
          aria-label={label + ' threshold'}
          value={input.value}
          onChange={(e) => set({ ...input, value: e.target.value })}
        />
      )}
      {input.mode === 'inside' && (
        <input
          type="number"
          step="any"
          aria-label={label + ' upper limit'}
          value={input.end}
          onChange={(e) => set({ ...input, end: e.target.value })}
        />
      )}
    </fieldset>
  )
}
function EditRule({
  row,
  save,
  close,
}: {
  row: Criterion
  save: (r: Criterion) => void
  close: () => void
}) {
  const [up, raise] = useState(() => form(row.up))
  const [down, lower] = useState(() => form(row.down))
  const [mark, toggle] = useState(!!row.mark)
  const pos = validate(up),
    neg = validate(down)
  return (
    <Dialog title={'Set criteria · ' + labels[row.point]} close={close}>
      <div className="modal-body scores-editor">
        <CriterionEditor label="Up arrow" input={up} set={raise} />
        <CriterionEditor label="Down arrow" input={down} set={lower} />
        <label>
          <input type="checkbox" checked={mark} onChange={(e) => toggle(e.target.checked)} /> Highlight
          row
        </label>
        <p>
          Ranges include both ends. Above and below are strict. If both match, the row shows ↕. Missing
          values have no score.
        </p>
        {pos === null || neg === null ? (
          <p role="status">Enter finite numbers in ascending order.</p>
        ) : null}
        <button
          className="action"
          disabled={pos === null || neg === null}
          onClick={() => {
            if (pos !== null && neg !== null) {
              save({ ...row, up: pos, down: neg, mark })
              close()
            }
          }}
        >
          Save criteria
        </button>
      </div>
    </Dialog>
  )
}
function EditGroup({
  scores,
  index,
  save,
  close,
}: {
  scores: Scores
  index: number
  save: (s: Scores) => void
  close: () => void
}) {
  const selection = scores.groups[index]
  const standard = index < defaults().length
  const [name, type] = useState(selection.name)
  const [list, set] = useState(selection.rows)
  const [clone, copy] = useState(false)
  const [remove, ask] = useState(false)
  const valid = groupName(name, scores.groups, clone ? -1 : index)
  function move(i: number, by: number) {
    const result = list.slice()
    result.splice(i + by, 0, ...result.splice(i, 1))
    set(result)
  }
  return (
    <Dialog title="Edit Phase Scores" close={close}>
      <div className="modal-body scores-editor">
        <div className="scores-buttons">
          <input
            aria-label="Group name"
            maxLength={28}
            disabled={!clone && standard}
            value={name}
            onChange={(e) => type(e.target.value)}
          />
          <button
            disabled={!clone && scores.groups.length >= limit}
            onClick={() => {
              type(clone ? selection.name : '')
              copy(!clone)
              ask(false)
            }}
          >
            {clone ? 'Edit original' : 'Save as…'}
          </button>
        </div>
        {(!valid || list.length === 0) && (
          <p role="status">Use a unique group name and include at least one metric.</p>
        )}
        {list.map(({ point }, i) => (
          <div className="scores-line" key={point}>
            <strong>{labels[point]}</strong>
            <IconButton
              label={'Move ' + labels[point] + ' up'}
              disabled={i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp size={14} />
            </IconButton>
            <IconButton
              label={'Move ' + labels[point] + ' down'}
              disabled={i === list.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown size={14} />
            </IconButton>
            <IconButton
              label={'Remove ' + labels[point]}
              onClick={() => set(list.filter((r) => r.point !== point))}
            >
              <X size={14} />
            </IconButton>
          </div>
        ))}
        <div className="scores-buttons">
          <Plus size={15} />
          <select
            aria-label="Add a data point"
            value=""
            disabled={list.length === points.length}
            onChange={(e) => {
              const point = e.target.value as Point
              if (points.includes(point)) set([...list, { point }])
            }}
          >
            <option value="" disabled>
              Add a data point
            </option>
            {points
              .filter((p) => !list.some((r) => p === r.point))
              .map((p) => (
                <option key={p} value={p}>
                  {labels[p]}
                </option>
              ))}
          </select>
        </div>
        <p>
          Choose a metric in the gadget to set its up and down criteria. Trend alignment counts the 20,
          50, 100 and 200-session moving averages below the last completed close. Raw ratios keep their
          provider units.
        </p>
        <div className="scores-buttons">
          {standard && !clone && (
            <button onClick={() => set(defaults()[index].rows)}>Reset fields</button>
          )}
          {!standard && !clone && (
            <button
              onClick={() => {
                if (!remove) {
                  ask(true)
                  return
                }
                save({
                  groups: scores.groups.filter((_, i) => i !== index),
                  selected: scores.groups[0].name,
                })
                close()
              }}
            >
              {remove ? 'Confirm delete' : 'Delete group'}
            </button>
          )}
          <button
            className="action"
            disabled={!valid || list.length === 0}
            onClick={() => {
              if (!valid || !list.length) return
              const groups = scores.groups.slice()
              groups[clone ? groups.length : index] = { name: valid, rows: list }
              save({ selected: valid, groups })
              close()
            }}
          >
            Apply group
          </button>
        </div>
      </div>
    </Dialog>
  )
}
const arrows = { up: '↑', down: '↓', neutral: '·', overlap: '↕', missing: '—' }
function Describe({ bars }: { bars: Bar[] }) {
  const { events } = useMemo(() => describeBars(bars, []), [bars])
  const last = bars.at(-1)
  if (!last) return <p>Completed history unavailable.</p>
  return (
    <div className="score-readout">
      <div>
        Close <strong>{unitPrice(last.close)}</strong> · {barDay(last.time)}
      </div>
      {events.slice(0, 5).map((e) => (
        <p key={e.kind + e.time}>
          {barDay(e.time)} · {e.label}
        </p>
      ))}
      {bars.length < 21 ? (
        <p>Not enough bars for every study.</p>
      ) : (
        !events.length && (
          <p>
            No channel break, range expansion, volume surge or RSI crossing in the last five sessions.
          </p>
        )
      )}
    </div>
  )
}

export default function ScoreGadget({ symbol, source, describe, onInspect }: Props) {
  const [scores, save, failed] = useStored('phase-scores.' + source, parseScores)
  const [edit, choose] = useState<Criterion | null>(null)
  const [manage, setup] = useState(false)
  const [requested, request] = useState('')
  const enabled = source === 'demo' || requested === symbol
  const index = scores.groups.findIndex((g) => g.name === scores.selected)
  const group: Scorecard = scores.groups[index]
  const needs = !describe && group.rows.some((r) => !(r.point in technical))
  const { bars, row, loading, error, refresh } = useSnapshot(symbol, source, enabled, needs)
  const values = phaseValues(bars, row)
  const day = bars.at(-1)
  return (
    <div className="score-card">
      <div className="scores-buttons">
        <button
          type="button"
          aria-label={'Open ' + symbol + ' daily chart'}
          onClick={() => onInspect(symbol)}
        >
          {symbol} · 1D
        </button>
        {!describe && (
          <>
            <select
              aria-label="Phase group"
              value={scores.selected}
              onChange={(e) => save({ ...scores, selected: e.target.value })}
            >
              {scores.groups.map((g) => (
                <option key={g.name}>{g.name}</option>
              ))}
            </select>
            <IconButton label="Edit Phase Scores" onClick={() => setup(true)}>
              <Settings2 size={14} />
            </IconButton>
          </>
        )}
      </div>
      {source === 'public' && needs && (
        <small>Public supplies price studies only. Financial ratios are unavailable.</small>
      )}
      {source !== 'demo' && (
        <button
          type="button"
          className="score-load"
          disabled={loading}
          onClick={() => (enabled ? refresh() : request(symbol))}
        >
          {loading ? 'Loading…' : enabled ? 'Refresh ' + symbol : 'Load ' + symbol}
        </button>
      )}
      {enabled && (
        <>
          {error && <p role="status">{error}</p>}
          {describe ? (
            <Describe bars={bars} />
          ) : (
            <>
              <p>
                {source === 'demo' ? 'Demo · ' : ''}Daily {day ? barDay(day.time) : 'unavailable'}
                {needs && ' · Ratios ' + (row?.date ?? 'unavailable')}
              </p>
              {group.rows.map((r) => {
                const current = values[r.point],
                  result = grade(r, current)
                return (
                  <button
                    className="score-metric"
                    type="button"
                    key={r.point}
                    aria-label={'Edit ' + labels[r.point] + ' criteria'}
                    data-highlight={r.mark || undefined}
                    data-result={result}
                    onClick={() => choose(r)}
                  >
                    {r.mark && <Star size={12} />}
                    <span>{labels[r.point]}</span>
                    <b title={current == null ? 'No observation' : String(current)}>
                      {displayScore(r.point, current)}
                    </b>
                    <strong aria-label={result}>{arrows[result]}</strong>
                  </button>
                )
              })}
            </>
          )}
        </>
      )}
      {edit && (
        <EditRule
          row={edit}
          close={() => choose(null)}
          save={(updated) => {
            const groups = scores.groups.slice()
            groups[index] = {
              ...group,
              rows: group.rows.map((r) => (r.point === edit.point ? updated : r)),
            }
            save({ ...scores, groups })
          }}
        />
      )}
      {manage && <EditGroup scores={scores} index={index} save={save} close={() => setup(false)} />}
      {failed && <p role="status">Could not save criteria.</p>}
    </div>
  )
}
