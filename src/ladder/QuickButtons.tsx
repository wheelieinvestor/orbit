import { useState } from 'react'
import { Settings2 } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { display, type Side } from './levels.ts'
import {
  buttonDraft,
  buttonSettings,
  commands,
  defaultButtons,
  quickOrder,
  type ButtonDraft,
  type Buttons,
  type Command,
} from './quickButtons.ts'
import './quickButtons.css'

export function ButtonRows({
  value,
  expanded,
  size,
  setSize,
  bid,
  ask,
  free,
  paused,
  stage,
  setup,
}: {
  value: Buttons
  expanded: boolean
  size: number
  setSize: (n: string) => void
  bid: number | null
  ask: number | null
  free: number
  paused: boolean
  stage: (side: Side, level: number, mode: 'close' | 'market' | 'limit') => void
  setup: () => void
}) {
  function action(key: Command) {
    const draft = quickOrder(key, bid, ask, size, free)
    const label = key === 'close' ? 'Close ' + free : commands[key]
    const hint =
      key === 'close'
        ? 'Stage a sale of all unreserved shares'
        : draft
          ? 'Stage a paper ' +
            draft.side +
            ' of ' +
            draft.shares +
            ' shares ' +
            (draft.mode === 'market' ? 'at market' : 'at a limit of ' + display(draft.level))
          : 'Enter a valid quantity and check quote availability'
    return (
      <button
        key={key}
        className={key === 'close' ? '' : key.startsWith('buy') ? 'ld-market-buy' : 'ld-market-sell'}
        type="button"
        title={hint}
        disabled={paused || !draft}
        onClick={() => {
          if (!paused && draft) stage(draft.side, draft.level, draft.mode)
        }}
      >
        {label}
      </button>
    )
  }
  return (
    <>
      <div className="ld-command-row" role="group" aria-label="Primary ladder buttons">
        {value.primary.map(action)}
      </div>
      {expanded && (
        <>
          {!!value.secondary.length && (
            <div className="ld-command-row" role="group" aria-label="More ladder buttons">
              {value.secondary.map(action)}
            </div>
          )}
          <div className="ld-sizes" role="group" aria-label="Quick quantities">
            {value.sizes.map((q) => (
              <button
                key={q}
                type="button"
                aria-pressed={size === q}
                aria-label={'Set ladder quantity to ' + q}
                onClick={() => setSize(String(q))}
              >
                {q}
              </button>
            ))}
            <button
              type="button"
              className="ld-button-settings"
              title="Customize buttons and share quantities"
              aria-label="Customize ladder buttons"
              onClick={setup}
            >
              <Settings2 size={14} />
            </button>
          </div>
        </>
      )}
    </>
  )
}

export function ButtonsDialog({
  value,
  apply,
  close,
}: {
  value: Buttons
  apply: (v: Buttons) => void
  close: () => void
}) {
  const [draft, edit] = useState(() => buttonDraft(value))
  const result = buttonSettings(draft)
  function update(key: keyof ButtonDraft, i: number, v: string) {
    edit((old) => ({ ...old, [key]: old[key].map((a, index) => (index === i ? v : a)) }))
  }
  const rows = ['primary', 'secondary'] as const
  return (
    <Dialog title="Customize ladder buttons" close={close}>
      <div className="modal-body ld-button-setup">
        <p>Buttons stage single paper orders. The click action applies to price rows.</p>
        {rows.map((row, j) => (
          <fieldset key={row}>
            <legend>{j ? 'Second row · expandable' : 'First row'}</legend>
            <div>
              {draft[row].map((v, i) => (
                <select
                  key={i}
                  aria-label={'Row ' + (j + 1) + ' button ' + (i + 1)}
                  value={v}
                  onChange={(e) => update(row, i, e.target.value)}
                >
                  <option value="">None</option>
                  {Object.entries(commands).map(([name, label]) => (
                    <option key={name} value={name}>
                      {label}
                    </option>
                  ))}
                </select>
              ))}
            </div>
          </fieldset>
        ))}
        <fieldset>
          <legend>Share quantity buttons</legend>
          <div>
            {draft.sizes.map((s, i) => (
              <input
                key={i}
                type="text"
                autoComplete="off"
                inputMode="numeric"
                aria-label={'Share preset ' + (i + 1)}
                value={s}
                placeholder="—"
                onChange={(e) => update('sizes', i, e.target.value)}
              />
            ))}
          </div>
        </fieldset>
        <p>Empty slots are skipped. The current quantity stays unchanged.</p>
        {typeof result === 'string' && <p role="alert">{result}</p>}
        <div className="actions">
          <button type="button" className="subtle" onClick={() => edit(buttonDraft(defaultButtons()))}>
            Restore defaults
          </button>
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="action"
            disabled={typeof result === 'string'}
            onClick={() => {
              if (typeof result !== 'string') apply(result)
            }}
          >
            Apply buttons
          </button>
        </div>
      </div>
    </Dialog>
  )
}
