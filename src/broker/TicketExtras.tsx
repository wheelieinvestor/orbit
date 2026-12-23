import { useState } from 'react'
import { Save, Trash2, Settings2, Plus, Minus } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { ephemeral } from '../lib/deviceStorage.ts'
import { unitPrice } from '../lib/format.ts'
import { canonical, invalidDraft, MAX_TIERS, type PaperDraft } from './engine.ts'
import { orderNames } from './presentation.ts'
import { describeRules } from './rules.ts'
import {
  allocate,
  MAX_TEMPLATES,
  sizeOK,
  templateName,
  type ExitFields,
  type TicketPreferences,
} from './templates.ts'

export function ExitEditor({
  rows,
  quantity,
  change,
  locked,
}: {
  rows: ExitFields[]
  quantity: number
  change: (rows: ExitFields[]) => void
  locked: boolean
}) {
  const add = () => change(allocate([...rows, { quantity: '', target: '', stop: '' }], quantity))
  return (
    <div className="paper-exits">
      <label className="paper-toggle">
        <input
          type="checkbox"
          checked={rows.length > 0}
          disabled={locked}
          onChange={(e) => (e.target.checked ? add() : change([]))}
        />{' '}
        First triggers OCO
      </label>
      {rows.length > 0 && (
        <>
          {rows.map((row, i) => (
            <fieldset key={i}>
              <legend>
                Exit {i + 1} · {rows.length === 1 ? quantity : row.quantity || '—'} sh
              </legend>
              {(['quantity', 'target', 'stop'] as const).map((key) =>
                key === 'quantity' && rows.length === 1 ? null : (
                  <label className="paper-exit-row" key={key}>
                    <span>
                      {key === 'target' ? 'Profit target' : key === 'quantity' ? 'Shares' : 'Stop price'}
                    </span>
                    <input
                      inputMode={key === 'quantity' ? 'numeric' : 'decimal'}
                      aria-label={'Exit ' + (i + 1) + ' ' + key}
                      autoComplete="off"
                      value={row[key]}
                      onChange={(e) => {
                        const v = e.target.value
                        if (key === 'quantity' ? /^\d{0,8}$/.test(v) : /^\d{0,8}(\.\d{0,4})?$/.test(v))
                          change(rows.map((r, j) => (i === j ? { ...r, [key]: v } : r)))
                      }}
                    />
                  </label>
                ),
              )}
            </fieldset>
          ))}
          <div className="paper-exit-actions">
            {rows.length < MAX_TIERS && (
              <button type="button" disabled={quantity <= rows.length} onClick={add}>
                <Plus size={13} />
                Add exit
              </button>
            )}
            {rows.length > 1 && (
              <>
                <button type="button" onClick={() => change(allocate(rows, quantity))}>
                  Split evenly
                </button>
                <button type="button" onClick={() => change(allocate(rows.slice(0, -1), quantity))}>
                  <Minus size={13} />
                  Last
                </button>
              </>
            )}
          </div>
          <p>On fill, each target and stop share one reservation. Filling either cancels its pair.</p>
        </>
      )}
    </div>
  )
}

export function TicketSettings({
  prefs,
  save,
  load,
  order,
  valid,
  failed,
}: {
  prefs: TicketPreferences
  save: (p: TicketPreferences) => void
  load: (d: PaperDraft) => void
  order: PaperDraft
  valid: boolean
  failed: boolean
}) {
  const [show, setShow] = useState(false)
  const close = () => setShow(false)
  const [name, setName] = useState('')
  const [qty, setQty] = useState('')
  const [step, setStep] = useState('')
  const [type, setType] = useState(prefs.type)
  const [tif, setTif] = useState(prefs.tif)
  const activeName = templateName(name)
  const rows = prefs.templates.filter((t) => t.draft.symbol === order.symbol)
  const exists = rows.some((t) => t.name.toLowerCase() === activeName.toLowerCase())
  const full = prefs.templates.length >= MAX_TEMPLATES
  const [pending, setPending] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  const validSize = sizeOK(Number(qty)) && sizeOK(Number(step))
  const list = all ? prefs.templates : rows
  return (
    <>
      <button
        className="paper-templates"
        onClick={() => {
          setQty(String(prefs.size))
          setStep(String(prefs.increment))
          setType(prefs.type)
          setTif(prefs.tif)
          setName('')
          setPending(null)
          setAll(false)
          setShow(true)
        }}
      >
        <Settings2 size={13} /> Templates & defaults{rows.length ? ' · ' + rows.length : ''}
      </button>
      {failed && <small className="paper-note">Ticket preferences could not be saved.</small>}
      {show && (
        <Dialog title="Paper templates & defaults" close={close}>
          <div className="modal-body paper-prefs">
            <h3>
              {order.symbol} · {order.side === 'buy' ? 'Buy' : 'Sell'} {order.quantity || '—'} ·{' '}
              {orderNames[order.type]}
            </h3>
            <p>
              Templates keep this symbol, exact prices and any rule dates. Review them before submitting.{' '}
              {ephemeral
                ? 'Reloading clears this page’s templates and defaults.'
                : 'This browser stores demo templates and defaults.'}
            </p>
            <div className="paper-name">
              <input
                placeholder="Template name"
                aria-label="Template name"
                value={name}
                maxLength={38}
                onChange={(e) => setName(e.target.value)}
              />
              <button
                className="action"
                disabled={!!invalidDraft(order) || !valid || !activeName || exists || full}
                onClick={() => {
                  save({
                    ...prefs,
                    templates: [...prefs.templates, { name: activeName, draft: canonical(order) }],
                  })
                  setName('')
                }}
              >
                <Save size={14} /> Save template
              </button>
            </div>
            {(!valid || exists || full) && (
              <p className="paper-note">
                {full
                  ? 'Remove a template to save another.'
                  : exists
                    ? 'Use a unique name for this symbol.'
                    : 'Complete the ticket with valid prices before saving.'}
              </p>
            )}
            <label className="paper-toggle">
              <input
                type="checkbox"
                checked={all}
                onChange={(e) => {
                  setAll(e.target.checked)
                  setPending(null)
                }}
              />{' '}
              Show all symbols · {prefs.templates.length}/{MAX_TEMPLATES}
            </label>
            {list.map((item) => {
              const d = item.draft
              const index = prefs.templates.indexOf(item)
              return (
                <div className="paper-preset" key={index}>
                  <button
                    disabled={d.symbol !== order.symbol}
                    onClick={() => {
                      load(d)
                      close()
                    }}
                    aria-label={'Load template ' + item.name}
                  >
                    <strong>{item.name}</strong>
                    <small>
                      {d.symbol} · {d.side} {d.quantity} · {orderNames[d.type]}{' '}
                      {d.limitPrice ? unitPrice(d.limitPrice) : ''}
                      {d.bracket ? ' · ' + d.bracket.length + ' OCO' : ''}
                      {d.rules ? ' · ' + describeRules(d.rules) : ''}
                    </small>
                  </button>
                  {pending === index ? (
                    <>
                      <button className="subtle" onClick={() => setPending(null)}>
                        Keep
                      </button>
                      <button
                        className="action danger"
                        onClick={() => {
                          save({ ...prefs, templates: prefs.templates.filter((t) => t !== item) })
                          setPending(null)
                        }}
                      >
                        Delete
                      </button>
                    </>
                  ) : (
                    <IconButton label={'Delete template ' + item.name} onClick={() => setPending(index)}>
                      <Trash2 size={15} />
                    </IconButton>
                  )}
                </div>
              )
            })}
            <h3>New tickets</h3>
            <p>Applies when opening a new symbol or ticket. No price or exit levels carry over.</p>
            <div className="paper-prefs-grid">
              <label>
                Default shares
                <input
                  aria-label="Default shares"
                  inputMode="numeric"
                  value={qty}
                  onChange={(e) => {
                    if (/^\d{0,8}$/.test(e.target.value)) setQty(e.target.value)
                  }}
                />
              </label>
              <label>
                Quantity step
                <input
                  aria-label="Quantity step"
                  inputMode="numeric"
                  value={step}
                  onChange={(e) => {
                    if (/^\d{0,8}$/.test(e.target.value)) setStep(e.target.value)
                  }}
                />
              </label>
              <label>
                Default type
                <select value={type} onChange={(e) => setType(e.target.value as PaperDraft['type'])}>
                  {Object.entries(orderNames).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Duration
                <select value={tif} onChange={(e) => setTif(e.target.value === 'day' ? 'day' : 'gtc')}>
                  <option value="day">DAY</option>
                  <option value="gtc">GTC</option>
                </select>
              </label>
            </div>
            <div className="actions">
              <button className="subtle" onClick={close}>
                Close
              </button>
              <button
                className="action"
                disabled={!validSize}
                onClick={() => {
                  save({ ...prefs, size: Number(qty), increment: Number(step), type, tif })
                  close()
                }}
              >
                Apply defaults
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
