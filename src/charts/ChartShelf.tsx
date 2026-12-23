import { useState } from 'react'
import { Pencil, Replace, Save, Trash2 } from 'lucide-react'
import { deviceStorage } from '../lib/deviceStorage.ts'
import { maxSets, readNamed, setName, type Named } from './chartSets.ts'

type Action = 'rename' | 'delete' | 'replace'
const verbs = { rename: 'Rename', delete: 'Delete', replace: 'Replace' }
export function ChartShelf<T>({
  storageKey,
  noun,
  read,
  value,
  apply,
  describe,
}: {
  storageKey: string
  noun: string
  read: (item: unknown) => T | undefined
  value: T
  apply: (v: T) => void
  describe: (v: T) => string
}) {
  function load() {
    try {
      return readNamed(JSON.parse(deviceStorage().getItem(storageKey) ?? '[]'), read)
    } catch {
      return null
    }
  }
  const [items, setItems] = useState(load)
  const [draft, setDraft] = useState('')
  const [notice, notify] = useState('')
  const [error, fail] = useState('')
  const [edit, setEdit] = useState<{ index: number; action: Action } | null>(null)
  const label = noun[0].toUpperCase() + noun.slice(1)
  if (!items)
    return (
      <p className="ct-chart-fineprint" role="alert">
        Could not read saved {noun}s. Existing data was left intact.
      </p>
    )
  const entries = items
  const selected = edit ? entries[edit.index] : null
  const clean = setName(draft)
  const saveable = read(value)
  function reset() {
    setEdit(null)
    setDraft('')
    fail('')
    notify('')
  }
  function commit(next: Named<T>[], message: string) {
    try {
      const latest = load()
      if (!latest) return fail('Storage is unavailable.')
      if (JSON.stringify(latest) !== JSON.stringify(entries)) {
        setItems(latest)
        reset()
        fail('Saved items changed in another view. Check the updated list and try again.')
        return
      }
      deviceStorage().setItem(storageKey, JSON.stringify(next))
      setItems(next)
      reset()
      notify(message)
    } catch {
      fail('Unable to save changes. Check storage space.')
    }
  }
  function save() {
    if (edit?.action === 'delete')
      return commit(
        entries.filter((_, i) => i !== edit.index),
        'Deleted ' + selected!.name + '.',
      )
    if (edit?.action === 'replace' && saveable !== undefined)
      return commit(
        entries.map((v, i) => (i === edit.index ? { ...v, value: saveable } : v)),
        'Updated ' + selected!.name + '.',
      )
    if (!clean) return fail('Enter a name with up to 32 characters.')
    if (entries.some((v, i) => i !== edit?.index && v.name.toLowerCase() === clean.toLowerCase()))
      return fail('That name is already in use.')
    if (edit?.action === 'rename')
      return commit(
        entries.map((v, i) => (i === edit.index ? { ...v, name: clean } : v)),
        'Renamed to ' + clean + '.',
      )
    if (entries.length >= maxSets || saveable === undefined) return
    commit([...entries, { name: clean, value: saveable }], 'Saved ' + clean + '.')
  }
  return (
    <section className="ct-shelf" aria-label={'Saved ' + noun + 's'}>
      <div className="ct-chart-title">
        Saved {noun}s · {entries.length}/{maxSets}
      </div>
      {edit && edit.action !== 'rename' ? (
        <div className="ct-kit-confirm">
          <p>
            {verbs[edit.action]} “{selected!.name}”
            {edit.action === 'replace' ? ' with the current settings' : ''}?
          </p>
          <div className="ct-kit-row">
            <button type="button" onClick={reset}>
              Cancel
            </button>
            <button
              type="button"
              className="ct-primary"
              disabled={edit.action === 'replace' && saveable === undefined}
              onClick={save}
            >
              Confirm {edit.action}
            </button>
          </div>
        </div>
      ) : (
        <div className="ct-kit-row">
          <input
            type="text"
            aria-label={label + ' name'}
            autoComplete="off"
            maxLength={32}
            placeholder={label + ' name'}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              fail('')
              notify('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                save()
              }
            }}
          />
          <button
            type="button"
            className="ct-primary"
            onClick={save}
            disabled={!edit && (entries.length >= maxSets || saveable === undefined)}
          >
            <Save size={13} />
            {edit ? 'Rename' : 'Save ' + noun}
          </button>
          {edit && (
            <button type="button" onClick={reset}>
              Cancel
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="ct-kit-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="ct-kit-notice" role="status">
          {notice}
        </p>
      )}
      {entries.map(({ name, value }, index) => (
        <div key={name} className="ct-shelf-item">
          <button
            type="button"
            className="ct-shelf-pick"
            disabled={!!edit}
            onClick={() => apply(value)}
            aria-label={'Load ' + noun + ' ' + name}
          >
            <b>{name}</b>
            <small>{describe(value)}</small>
          </button>
          <div className="ct-kit-row">
            {(['rename', 'replace', 'delete'] as const).map((action) => {
              const Icon = action === 'rename' ? Pencil : action === 'delete' ? Trash2 : Replace
              const title = verbs[action] + ' ' + noun + ' ' + name
              return (
                <button
                  type="button"
                  key={action}
                  title={title}
                  aria-label={title}
                  disabled={!!edit}
                  onClick={(e) => {
                    reset()
                    setEdit({ index, action })
                    if (action === 'rename') setDraft(name)
                    const shelf = e.currentTarget.closest('.ct-shelf')
                    if (shelf)
                      requestAnimationFrame(() => {
                        shelf.scrollIntoView({ block: 'nearest' })
                        shelf.querySelector<HTMLElement>('input,.ct-kit-confirm button')?.focus()
                      })
                  }}
                >
                  <Icon size={14} />
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </section>
  )
}
