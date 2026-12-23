import { useState } from 'react'
import { Bookmark, Trash2 } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { useStored } from '../lib/store.ts'
import { parseSetup, readTemplates, savedLimit, type DerivativeSettings } from './derivativeScanSaved.ts'
import type { Source } from '../../shared/model.ts'

export function ScanPresets({
  setup,
  disabled,
  invalid,
  source,
  load,
}: {
  setup: DerivativeSettings
  disabled: boolean
  invalid: boolean
  source: Source
  load: (s: DerivativeSettings) => void
}) {
  const single = setup.family === 'Single'
  const [saved, store, failed] = useStored(
    'derivative-scans.' + source + (single ? '.options' : '.spreads'),
    (raw) => readTemplates(raw, single),
  )
  const [action, open] = useState<'save' | 'delete' | null>(null)
  const [name, entry] = useState('')
  const clean = parseSetup(setup, single)
  const active = saved.find((s) => JSON.stringify(s.setup) === JSON.stringify(clean))
  const taken = saved.some((s) => s.name.toLowerCase() === name.trim().toLowerCase())
  const remove = action === 'delete'
  const canSave =
    !!clean && !disabled && !invalid && saved.length < savedLimit && !taken && !!name.trim()
  return (
    <>
      <select
        aria-label="Load derivative search"
        disabled={disabled || !saved.length}
        value={active?.name ?? ''}
        onChange={(e) => {
          const found = saved.find((s) => s.name === e.target.value)
          if (found) load(found.setup)
        }}
      >
        <option value="" disabled>
          {saved.length ? 'Load search…' : 'Saved searches'}
        </option>
        {saved.map((s) => (
          <option key={s.name}>{s.name}</option>
        ))}
      </select>
      <button
        type="button"
        disabled={disabled || invalid || !!active || saved.length >= savedLimit || !clean}
        title={
          saved.length >= savedLimit ? 'Delete a saved search to make space' : 'Save setup and filters'
        }
        onClick={() => {
          entry('')
          open('save')
        }}
      >
        <Bookmark size={13} />
        Save search
      </button>
      {active && (
        <button
          type="button"
          disabled={disabled}
          aria-label="Delete saved search"
          onClick={() => {
            entry(active.name)
            open('delete')
          }}
        >
          <Trash2 size={13} />
        </button>
      )}
      {failed && <small role="status">Searches not saved</small>}
      {action && (
        <Dialog
          title={remove ? 'Delete saved search' : 'Save derivative search'}
          close={() => open(null)}
        >
          <form
            className="ds-save"
            onSubmit={(e) => {
              e.preventDefault()
              if (remove) store((prev) => prev.filter((s) => s.name !== name))
              else if (canSave && clean) store((prev) => [...prev, { name: name.trim(), setup: clean }])
              else return
              open(null)
            }}
          >
            {remove ? (
              <p>Delete “{name}”? Your current results will stay open.</p>
            ) : (
              <>
                <p>
                  Save setup, filters and sorting{' '}
                  {source !== 'demo' ? 'for this connected page' : 'on this device'}. Loading a search
                  never requests prices. Choose Run scan for a new snapshot.
                </p>
                {setup.scope === 'symbol' && <p>This search follows the selected symbol.</p>}
                <label>
                  Search name
                  <input
                    data-focus
                    maxLength={36}
                    value={name}
                    required
                    onChange={(e) => entry(e.target.value)}
                  />
                </label>
                {taken && <p role="alert">That name is taken.</p>}
              </>
            )}
            <div>
              <button type="button" className="subtle" onClick={() => open(null)}>
                Cancel
              </button>
              <button className={'action' + (remove ? ' danger' : '')} disabled={!remove && !canSave}>
                {remove ? 'Delete' : 'Save'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
