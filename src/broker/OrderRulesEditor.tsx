import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { indices, isSymbol } from '../../shared/symbols.ts'
import { Dialog, IconButton } from '../components/Core.tsx'
import { shareValue } from '../lib/format.ts'
import { conditionValue, quoteIssue, type PaperDraft } from './engine.ts'
import {
  copyRules,
  describeRules,
  easternInput,
  matchesCondition,
  parseEastern,
  ruleIssue,
  ruleTime,
  type ConditionGroup,
  type OrderRules,
  type PriceCondition,
} from './rules.ts'

type ConditionInput = Omit<PriceCondition, 'threshold'> & { threshold: string }
interface Props {
  draft: PaperDraft
  quotes: ReadonlyMap<string, Quote>
  source: Source
  asOf: number
  close: () => void
  save: (rules?: OrderRules) => void
}

function useGroup(initial?: ConditionGroup) {
  const [join, setJoin] = useState<ConditionGroup['join']>(initial?.join ?? 'any')
  const [rows, setRows] = useState<ConditionInput[]>(() =>
    (initial?.conditions ?? []).map((row) => ({ ...row, threshold: String(row.threshold) })),
  )
  const edit = (index: number, patch: Partial<ConditionInput>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  const value: ConditionGroup = {
    join,
    conditions: rows.map((r) => ({ ...r, threshold: Number(r.threshold) })),
  }
  return { value, rows, setRows, join, setJoin, edit }
}

export function OrderRulesEditor({ draft, quotes, source, asOf, close, save }: Props) {
  const initial = draft.rules
  const [times, setTimes] = useState(() => ({
    submitAt: initial?.submitAt ? easternInput(initial.submitAt) : null,
    cancelAt: initial?.cancelAt ? easternInput(initial.cancelAt) : null,
  }))
  const submit = useGroup(initial)
  const cancel = useGroup(initial?.cancelWhen)
  const choices = [
    ...new Set([
      draft.symbol,
      ...quotes.keys(),
      ...[...submit.rows, ...cancel.rows].map((r) => r.symbol),
    ]),
  ]
    .filter((s) => isSymbol(s) && !indices.has(s))
    .sort()
  const rules: OrderRules = {
    ...(times.submitAt !== null ? { submitAt: parseEastern(times.submitAt) ?? NaN } : {}),
    ...(times.cancelAt !== null ? { cancelAt: parseEastern(times.cancelAt) ?? NaN } : {}),
    ...submit.value,
    ...(cancel.rows.length ? { cancelWhen: cancel.value } : {}),
  }
  const issue = ruleIssue(rules, asOf, draft.tif)
  return (
    <Dialog title="Order rules" close={close} wide>
      <div className="modal-body paper-rules">
        <div className="paper-rule-title">
          <b>
            {draft.side === 'buy' ? 'Buy' : 'Sell'} {draft.quantity || '—'} {draft.symbol} · Limit{' '}
            {shareValue(draft.limitPrice || null)}
          </b>
          <span className="paper-badge">PAPER · {draft.tif?.toUpperCase() ?? 'GTC'}</span>
        </div>
        <section>
          <div className="paper-rule-title">
            <h3>Schedule</h3>
            <span>
              {source === 'demo' ? 'Frozen' : 'Now'} · {ruleTime(asOf)}
            </span>
          </div>
          {(['submitAt', 'cancelAt'] as const).map((key) => {
            const label = key === 'submitAt' ? 'Submit at' : 'Cancel at'
            return (
              <div className="paper-rule-time" key={key}>
                <label className="paper-toggle">
                  <input
                    type="checkbox"
                    checked={times[key] !== null}
                    onChange={(e) =>
                      setTimes({
                        ...times,
                        [key]: e.target.checked
                          ? easternInput(key === 'submitAt' ? asOf + 60 : (rules.submitAt || asOf) + 600)
                          : null,
                      })
                    }
                  />
                  {label}
                </label>
                <input
                  aria-label={label + ' (ET)'}
                  type="datetime-local"
                  step={60}
                  disabled={times[key] === null}
                  value={times[key] ?? ''}
                  onChange={(e) => setTimes({ ...times, [key]: e.target.value })}
                />
                <span>ET</span>
              </div>
            )
          })}
        </section>
        <ConditionEditor
          group={submit}
          draft={draft}
          quotes={quotes}
          source={source}
          asOf={asOf}
          choices={choices}
        />
        <ConditionEditor
          group={cancel}
          draft={draft}
          quotes={quotes}
          source={source}
          asOf={asOf}
          choices={choices}
          canceling
        />
        <p>
          Use quotes on this desk. MARK is the bid/ask midpoint. Missing or stale quotes cannot satisfy a
          condition.
          {cancel.rows.length
            ? ' Cancellation takes priority, even before Submit at. Every cancel quote must be current before activation or fill.'
            : ''}
        </p>
        <div className="paper-rule-summary" role="status">
          {issue || describeRules(rules)}
        </div>
        <p>
          {source === 'demo' ? 'Demo time is frozen. Future times won’t arrive. ' : ''}
          Only a visible desk checks rules. Once activated, the limit stays active until fill,
          cancellation or expiry.
        </p>
        <div className="actions">
          {initial && (
            <button className="text-action" onClick={() => save()}>
              Remove rules
            </button>
          )}
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button className="action" disabled={!!issue} onClick={() => save(copyRules(rules))}>
            Save rules
          </button>
        </div>
      </div>
    </Dialog>
  )
}

function ConditionEditor({
  group,
  draft,
  quotes,
  source,
  asOf,
  choices,
  canceling = false,
}: Pick<Props, 'draft' | 'quotes' | 'source' | 'asOf'> & {
  group: ReturnType<typeof useGroup>
  choices: string[]
  canceling?: boolean
}) {
  const { rows, setRows, join, setJoin, edit } = group
  return (
    <section>
      <div className="paper-rule-title">
        <h3>{canceling ? 'Cancel when' : 'Submit when'}</h3>
        {rows.length === 2 && (
          <select
            aria-label={canceling ? 'Match cancel conditions' : 'Match conditions'}
            value={join}
            onChange={(e) => setJoin(e.target.value === 'all' ? 'all' : 'any')}
          >
            <option value="any">Any condition</option>
            <option value="all">All conditions</option>
          </select>
        )}
        {rows.length < 2 && (
          <button
            className="text-action"
            onClick={() =>
              setRows([
                ...rows,
                {
                  symbol: draft.symbol,
                  method: 'mark',
                  comparison: !!rows.length !== canceling ? 'lte' : 'gte',
                  threshold: '',
                },
              ])
            }
          >
            <Plus size={14} /> {canceling ? 'Add cancel condition' : 'Add condition'}
          </button>
        )}
      </div>
      {rows.map((row, i) => {
        const name = (canceling ? 'Cancel condition ' : 'Condition ') + (i + 1) + ' '
        const quote = quotes.get(row.symbol)
        const reason = quoteIssue(row.symbol, quote, asOf, source)
        const condition = group.value.conditions[i]
        const value = quote && !reason ? conditionValue(condition, quote) : null
        return (
          <div className="paper-rule-row" key={i}>
            <label>
              Symbol
              <select
                aria-label={name + 'symbol'}
                value={row.symbol}
                onChange={(e) => edit(i, { symbol: e.target.value, threshold: '' })}
              >
                {choices.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Method
              <select
                aria-label={name + 'method'}
                value={row.method}
                onChange={(e) => edit(i, { method: e.target.value as PriceCondition['method'] })}
              >
                <option value="mark">MARK</option>
                <option value="bid">BID</option>
                <option value="ask">ASK</option>
              </select>
            </label>
            <label>
              Trigger
              <select
                aria-label={name + 'trigger'}
                value={row.comparison}
                onChange={(e) => edit(i, { comparison: e.target.value === 'lte' ? 'lte' : 'gte' })}
              >
                <option value="gte">≥</option>
                <option value="lte">≤</option>
              </select>
            </label>
            <label>
              Price ($)
              <input
                aria-label={name + 'price'}
                inputMode="decimal"
                value={row.threshold}
                placeholder="0.00"
                autoComplete="off"
                onChange={(e) => {
                  if (/^\d{0,8}(\.\d{0,4})?$/.test(e.target.value))
                    edit(i, { threshold: e.target.value })
                }}
              />
            </label>
            <IconButton
              label={(canceling ? 'Remove cancel condition ' : 'Remove condition ') + (i + 1)}
              onClick={() => {
                setRows(rows.filter((_, j) => j !== i))
                setJoin('any')
              }}
            >
              <Trash2 size={15} />
            </IconButton>
            <small>
              {row.symbol} {row.method.toUpperCase()} ·{' '}
              {value === null
                ? (reason ?? 'Quote unavailable')
                : '$' +
                  value +
                  (condition.threshold > 0
                    ? matchesCondition(condition, value)
                      ? ' · Met now'
                      : ' · Waiting'
                    : '')}
            </small>
          </div>
        )
      })}
    </section>
  )
}
