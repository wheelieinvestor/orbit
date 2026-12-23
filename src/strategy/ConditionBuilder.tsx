import { useState } from 'react'
import { Dialog } from '../components/Core.tsx'
import {
  addedRule,
  buildScript,
  choices,
  comparisons,
  maxRules,
  operand,
  presets,
  type BuilderMode,
  type Comparison,
  type Field,
  type Group,
  type Operand,
  type Plan,
  type Rule,
} from './conditions.ts'
import './conditions.css'

function OperandInput({
  label,
  value,
  change,
  left = false,
}: {
  label: string
  value: Operand
  change: (operand: Operand) => void
  left?: boolean
}) {
  const valueInput = value.field === 'Value'
  const period = 'period' in choices[value.field]
  return (
    <div className="scb-operand">
      <select
        aria-label={label + ' series'}
        value={value.field}
        onChange={(e) => change(operand(e.target.value as Field))}
      >
        {Object.keys(choices)
          .filter((f) => !left || f !== 'Value')
          .map((f) => (
            <option key={f}>{f}</option>
          ))}
      </select>
      {(valueInput || period) && (
        <input
          className={valueInput ? 'scb-number' : ''}
          aria-label={label + (period ? ' period' : ' value')}
          title={period ? 'Period in bars' : 'Comparison value'}
          inputMode={valueInput ? 'decimal' : 'numeric'}
          maxLength={valueInput ? 22 : 3}
          value={value.parameter}
          onChange={(e) => change({ ...value, parameter: e.target.value })}
        />
      )}
    </div>
  )
}

function Conditions({
  title,
  group,
  update,
}: {
  title: string
  group: Group
  update: (next: Group) => void
}) {
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="scb-line">
        <select
          aria-label={title + ' logic'}
          value={group.join}
          onChange={(e) => update({ ...group, join: e.target.value === 'all' ? 'all' : 'any' })}
        >
          <option value="all">Match all</option>
          <option value="any">Match any</option>
        </select>
        <button
          type="button"
          disabled={group.rules.length >= maxRules}
          aria-label={'Add ' + title.toLowerCase() + ' condition'}
          onClick={() => update({ ...group, rules: [...group.rules, addedRule()] })}
        >
          + Condition
        </button>
      </div>
      {group.rules.map((r, index) => {
        const label = title + ' ' + (index + 1)
        const edit = (patch: Partial<Rule>) =>
          update({
            ...group,
            rules: group.rules.map((rule, i) => (index === i ? { ...rule, ...patch } : rule)),
          })
        return (
          <div className="scb-rule" key={index}>
            <OperandInput
              label={label + ' left'}
              left
              value={r.left}
              change={(left) => edit({ left })}
            />
            <select
              className="scb-test"
              aria-label={label + ' comparison'}
              value={r.operator}
              onChange={(e) => edit({ operator: e.target.value as Comparison })}
            >
              {comparisons.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <OperandInput label={label + ' right'} value={r.right} change={(right) => edit({ right })} />
            <div className="scb-window">
              <label>
                Within{' '}
                <input
                  aria-label={label + ' lookback'}
                  maxLength={3}
                  inputMode="numeric"
                  value={r.within}
                  onChange={(e) => edit({ within: e.target.value })}
                />{' '}
                {r.within === '1' ? 'bar' : 'bars'}
              </label>
              {group.rules.length > 1 && (
                <button
                  type="button"
                  aria-label={'Remove ' + label}
                  onClick={() => update({ ...group, rules: group.rules.filter((_, i) => i !== index) })}
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        )
      })}
    </fieldset>
  )
}

export function ConditionBuilder({
  initial,
  start,
  close,
  load,
}: {
  initial: Plan
  start: BuilderMode
  close: () => void
  load: (plan: Plan, code: string, mode: BuilderMode) => void
}) {
  const [mode, setMode] = useState(start)
  const [plan, setPlan] = useState(initial)
  let code = '',
    error = ''
  try {
    code = buildScript(plan, mode)
  } catch (e) {
    error = e instanceof Error ? e.message : 'Check these conditions.'
  }
  return (
    <Dialog title="Condition builder" wide close={close}>
      <div className="scb">
        <div className="scb-line scb-top">
          <div>
            {(['Strategy', 'Scan'] as const).map((m) => (
              <button type="button" key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
                {m}
              </button>
            ))}
          </div>
          <select
            aria-label="Condition template"
            value=""
            onChange={(e) => setPlan(presets[e.target.value as keyof typeof presets]())}
          >
            <option value="" disabled>
              Load template…
            </option>
            {Object.keys(presets).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>
        <p>Each window includes the current bar. A period next to a study sets its length.</p>
        <Conditions
          title={mode === 'Scan' ? 'Scan' : 'Entry'}
          group={plan.entry}
          update={(entry) => setPlan({ ...plan, entry })}
        />
        {mode === 'Strategy' && (
          <Conditions title="Exit" group={plan.exit} update={(exit) => setPlan({ ...plan, exit })} />
        )}
        <div className="scb-heading">Script preview</div>
        {error ? (
          <p role="alert" className="negative">
            {error}
          </p>
        ) : (
          <pre aria-label="Generated script">{code}</pre>
        )}
        <p>
          {mode === 'Strategy'
            ? 'Use script replaces the editor draft. Select Run test to simulate.'
            : 'Apply to scan loads the formula. Choose the universe and select Scan symbols to run it.'}{' '}
          Restore draft returns to your previous text.
        </p>
        <div className="scb-line scb-foot">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="scb-apply"
            onClick={() => load(plan, code, mode)}
            disabled={!code || !!error}
          >
            {mode === 'Scan' ? 'Apply to scan' : 'Use script'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
