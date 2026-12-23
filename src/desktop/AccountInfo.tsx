import { useState } from 'react'
import { ArrowDown, ArrowUp, EyeOff, Settings2 } from 'lucide-react'
import type { Quote } from '../../shared/model.ts'
import { Dialog, IconButton } from '../components/Core.tsx'
import { useStored } from '../lib/store.ts'
import { money, tone } from '../lib/format.ts'
import { paperFields, paperInfo, readFields, type SidebarDesk } from './sidebarDesk.ts'

const paperDefaults = [
  'Net liquidation',
  'Available cash',
  'Stock value',
  'Open P/L',
  'Realized P/L',
] as const
function Metrics<T extends string>({
  options,
  values,
  defaults,
  label,
  storage,
}: {
  options: readonly T[]
  values: Record<T, number | null>
  defaults: readonly T[]
  label: (field: T) => string
  storage: string
}) {
  const [fields, set, failed] = useStored(storage, (raw) => readFields<T>(raw, options, defaults))
  const [pending, edit] = useState<T[] | null>(null)
  function move(from: number, to: number) {
    if (!pending || to < 0 || to >= pending.length) return
    const next = pending.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    edit(next)
  }
  return (
    <>
      <dl>
        {fields.map((f) => (
          <div key={f}>
            <dt>{label(f)}</dt>
            <dd className={label(f).endsWith('P/L') ? tone(values[f]) : ''}>
              {['Positions', 'Working', 'Queued'].includes(f) ? values[f] : money(values[f])}
            </dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={() => edit(fields)}>
        <Settings2 size={13} /> Choose fields
      </button>
      {failed && <p className="sg-error">Could not save the chosen fields.</p>}
      {pending && (
        <Dialog title="Account Info fields" close={() => edit(null)}>
          <div className="modal-body sg-info-fields">
            {[...pending, ...options.filter((f) => !pending.includes(f))].map((f, i) => {
              const on = pending.includes(f)
              return (
                <div key={f}>
                  <label>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={on && pending.length === 1}
                      onChange={() => edit(on ? pending.filter((x) => x !== f) : [...pending, f])}
                    />
                    {label(f)}
                  </label>
                  {on && (
                    <>
                      <IconButton
                        label={'Move ' + label(f) + ' up'}
                        disabled={i === 0}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp size={14} />
                      </IconButton>
                      <IconButton
                        label={'Move ' + label(f) + ' down'}
                        disabled={i === pending.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown size={14} />
                      </IconButton>
                    </>
                  )}
                </div>
              )
            })}
            <footer>
              <button type="button" onClick={() => edit([...defaults])}>
                Defaults
              </button>
              <button
                type="button"
                onClick={() => {
                  set(pending)
                  edit(null)
                }}
              >
                Apply fields
              </button>
            </footer>
          </div>
        </Dialog>
      )}
    </>
  )
}
export function AccountInfo({ desk, quotes }: { desk: SidebarDesk; quotes: Map<string, Quote> }) {
  const [view, set] = useState<'paper' | 'hidden'>('paper')
  return (
    <div className="sg-account-info">
      {view !== 'hidden' && (
        <div className="sg-mini-tools">
          <strong>Paper · Stocks</strong>
          <IconButton label="Hide sidebar balances" onClick={() => set('hidden')}>
            <EyeOff size={14} />
          </IconButton>
        </div>
      )}
      {view === 'paper' && (
        <>
          <Metrics
            storage={'info.paper.fields.' + desk.book.source}
            options={paperFields}
            defaults={paperDefaults}
            label={(f) => f}
            values={paperInfo(desk.book, quotes)}
          />
          <button type="button" onClick={desk.monitor}>
            Open paper activity
          </button>
        </>
      )}
      {view !== 'paper' && (
        <button type="button" onClick={() => set('paper')}>
          Show paper balances
        </button>
      )}
    </div>
  )
}
