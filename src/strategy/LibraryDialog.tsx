import { useState } from 'react'
import { Star } from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { ephemeral } from '../lib/deviceStorage.ts'
import { maxFormulas, saveFormula, useFormulas } from './formulas.ts'
import './formula.css'

export function LibraryDialog({
  source,
  code,
  load,
  close,
}: {
  source: Source
  code: string
  load: (code: string) => void
  close: () => void
}) {
  const { formulas, update } = useFormulas(source)
  const [name, rename] = useState('')
  const [choice, choose] = useState(formulas.find((f) => f.code === code)?.id ?? '')
  const selected = formulas.find((f) => f.id === choice)
  const [message, notify] = useState('')
  const [confirm, stage] = useState<'delete' | 'update' | null>(null)
  function perform(fn: () => void) {
    try {
      fn()
      stage(null)
      notify('Saved.')
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Cannot save the formula.')
    }
  }
  function keep(existing: boolean, replace = false) {
    perform(() => {
      const item = {
        id: existing ? selected!.id : crypto.randomUUID(),
        name: name.trim() || (existing ? selected!.name : ''),
        code: existing && !replace ? selected!.code : code,
        favorite: existing && !!selected!.favorite,
      }
      update(saveFormula(formulas, item))
      choose(item.id)
      rename('')
    })
  }
  return (
    <Dialog title="Formula library" close={close}>
      <div className="fl-panel">
        <p>
          Use a saved study in Charts, MarketWatch or Strategy Lab.{' '}
          {ephemeral ? 'Saved for this session.' : 'Saved in this browser.'} {formulas.length}/
          {maxFormulas}
        </p>
        <div className="fl-row">
          <input
            data-focus
            aria-label="Formula name"
            placeholder="Name this formula"
            maxLength={40}
            value={name}
            onChange={(e) => {
              rename(e.target.value)
              stage(null)
              notify('')
            }}
          />
          <button className="fl-primary" disabled={!name.trim()} onClick={() => keep(false)}>
            Save as new
          </button>
        </div>
        <div role="status">{message}</div>
        {formulas.length > 0 && (
          <>
            <label>
              Saved formulas
              <select
                aria-label="Saved formulas"
                value={choice}
                onChange={(e) => {
                  choose(e.target.value)
                  stage(null)
                  notify('')
                  rename('')
                }}
              >
                <option value="">Choose a formula…</option>
                {formulas.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.favorite ? '★ ' : ''}
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            {selected && (
              <>
                <pre>{selected.code}</pre>
                <div className="fl-row">
                  <button
                    className="fl-primary"
                    onClick={() => {
                      load(selected.code)
                      close()
                    }}
                  >
                    Load in editor
                  </button>
                  <button
                    aria-label="Favorite formula"
                    aria-pressed={selected.favorite}
                    onClick={() =>
                      perform(() =>
                        update(saveFormula(formulas, { ...selected, favorite: !selected.favorite })),
                      )
                    }
                  >
                    <Star size={14} fill={selected.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button disabled={!name.trim()} onClick={() => keep(true)}>
                    Rename
                  </button>
                  <button disabled={selected.code === code} onClick={() => stage('update')}>
                    Replace
                  </button>
                  <button onClick={() => stage('delete')}>Delete</button>
                </div>
                {confirm && (
                  <div className="fl-row fl-confirm">
                    <p>
                      {confirm === 'delete'
                        ? 'Remove “' + selected.name + '” from this library and its charts?'
                        : 'Replace “' + selected.name + '” with the editor’s current script?'}
                    </p>
                    <button onClick={() => stage(null)}>Keep original</button>
                    <button
                      onClick={() => {
                        if (confirm === 'delete')
                          perform(() => {
                            update(formulas.filter((f) => f.id !== choice))
                            choose('')
                          })
                        else keep(true, true)
                      }}
                    >
                      {confirm === 'delete' ? 'Confirm delete' : 'Confirm replace'}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
