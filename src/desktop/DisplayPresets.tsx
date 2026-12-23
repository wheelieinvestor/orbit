import { useId, useRef, useState, type ComponentType } from 'react'
import { ChevronDown, PanelsTopLeft, Save } from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { layouts } from '../lib/store.ts'
import { planCharts, shapeNames, type Box } from './chartLayout.ts'
import { gridWidgets, type DisplayFile } from './displayFile.ts'
import {
  editDisplayPresets,
  maxDisplayPresets,
  maxPresetName,
  PresetChanged,
  readDisplayPresets,
  type PresetAction,
} from './displayPresets.ts'
import './displayPresets.css'

type Props = {
  source: Source
  onApplied: () => void
  Review: ComponentType<{ file: DisplayFile }>
}

function flexBoxes(grid: NonNullable<DisplayFile['flexible']>, box: Box): Box[] {
  if (grid.kind === 'cell') return [box]
  const axis = grid.kind === 'right' ? 'width' : 'height'
  const start = grid.kind === 'right' ? 'left' : 'top'
  const leading = (box[axis] * grid.ratio) / 100
  return [
    ...flexBoxes(grid.a, { ...box, [axis]: leading }),
    ...flexBoxes(grid.b, { ...box, [start]: box[start] + leading, [axis]: box[axis] - leading }),
  ]
}

function Thumbnail({ file }: { file: DisplayFile }) {
  const { desk, flexible } = file
  const bounds = { left: 0, top: 0, width: 1280, height: 800 }
  const setup = file.layouts[layouts.indexOf(desk.layout)]
  const boxes = flexible
    ? flexBoxes(flexible, bounds)
    : planCharts(desk.layout, setup, desk.sizes, bounds).panes
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 1280 800" width="48" height="30">
        {boxes.map(({ left, top, width, height }, i) => (
          <rect key={i} x={left} y={top} width={width} height={height} rx="44" />
        ))}
      </svg>
      <small>
        {flexible
          ? 'Flexible Grid · ' + gridWidgets(flexible).length + ' cells'
          : desk.layout + ' · ' + shapeNames[setup.orientation]}
        {' · '}
        {desk.classic ? 'Classic' : 'Modern'}
      </small>
    </>
  )
}

function read(source: Source) {
  try {
    return readDisplayPresets(source)
  } catch {
    return null
  }
}

type Mode = 'preview' | 'rename' | 'replace' | 'remove'
function Editor({ source, onApplied, Review }: Props) {
  const [book, update] = useState(() => read(source))
  const [name, setName] = useState('')
  const [selected, select] = useState('')
  const [mode, change] = useState<Mode>('preview')
  const [newName, rename] = useState('')
  const [error, warn] = useState('')
  const [status, announce] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  const id = useId()
  if (!book)
    return (
      <p role="alert">
        Unable to read saved display presets. Check your browser storage. Your settings are unchanged.
      </p>
    )

  const full = book.entries.length >= maxDisplayPresets
  function choose(label = '') {
    select(label)
    change('preview')
    warn('')
    announce('')
  }
  function edit(action: PresetAction, message: string) {
    if (!book) return
    try {
      const next = editDisplayPresets(book, action)
      if (action.kind === 'apply') {
        onApplied()
        return
      }
      update(next)
      if (action.kind === 'save') setName('')
      if (action.kind === 'save' || action.kind === 'remove') {
        choose()
        if (action.kind === 'remove') requestAnimationFrame(() => field.current?.focus())
      } else {
        choose(action.kind === 'rename' ? action.next.trim().normalize('NFC') : selected)
        requestAnimationFrame(() => active.current?.focus())
      }
      announce(message)
    } catch (err) {
      if (err instanceof PresetChanged) {
        update(read(source))
        choose()
      }
      announce('')
      warn(
        err instanceof Error && !(err instanceof DOMException)
          ? err.message
          : 'Unable to update display presets. Check available browser storage.',
      )
    }
  }

  function manage(next: Mode) {
    warn('')
    announce('')
    change(next)
    if (next === 'rename') rename(selected)
    if (next === 'preview') active.current?.focus()
  }

  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </>
  )

  return (
    <div className="dp-body">
      <p>
        Save chart styles, studies and panel sizes. Applying a preset keeps your current symbols.{' '}
        {ephemeral ? 'Presets clear on reload.' : 'Presets stay in this browser.'}
      </p>
      <form
        className="dp-name"
        onSubmit={(e) => {
          e.preventDefault()
          edit({ kind: 'save', name }, 'Display preset saved.')
        }}
      >
        <input
          ref={field}
          type="text"
          aria-label="New display preset name"
          autoComplete="off"
          maxLength={maxPresetName}
          value={name}
          placeholder={full ? 'Limit reached' : 'Preset name'}
          disabled={full}
          onChange={(e) => {
            setName(e.target.value)
            if (selected || error || status) choose()
          }}
        />
        <button className="subtle" type="submit" disabled={full || !name.trim()}>
          <Save size={14} /> Save preset
        </button>
      </form>
      {!selected && feedback}
      <div className="dp-count">
        Saved displays · {book.entries.length} / {maxDisplayPresets}
      </div>
      {book.entries.map(({ name: label, file }) => {
        const open = selected === label
        return (
          <div key={label} className="dp-row">
            <button
              type="button"
              className="dp-select"
              aria-label={'Preview ' + label}
              aria-expanded={open}
              aria-controls={open ? id : undefined}
              ref={open ? active : undefined}
              onClick={() => choose(open ? '' : label)}
            >
              <strong>{label}</strong>
              <Thumbnail file={file} />
              <ChevronDown size={14} />
            </button>
            {open && (
              <section id={id} className="df-preview" aria-label={'Display preview for ' + label}>
                {mode === 'preview' ? (
                  <>
                    <div className="df-buttons">
                      <button
                        type="button"
                        className="action"
                        onClick={() => edit({ kind: 'apply', name: label }, '')}
                      >
                        Apply preset
                      </button>
                      <button type="button" className="subtle" onClick={() => manage('rename')}>
                        Rename
                      </button>
                      <button type="button" className="subtle" onClick={() => manage('replace')}>
                        Update
                      </button>
                      <button type="button" className="subtle" onClick={() => manage('remove')}>
                        Remove
                      </button>
                    </div>
                    <details>
                      <summary>Review display settings</summary>
                      <Review file={file} />
                    </details>
                  </>
                ) : mode === 'rename' ? (
                  <form
                    className="dp-name"
                    onSubmit={(e) => {
                      e.preventDefault()
                      edit({ kind: 'rename', name: label, next: newName }, 'Display preset renamed.')
                    }}
                  >
                    <input
                      autoFocus
                      aria-label="Rename display preset"
                      autoComplete="off"
                      maxLength={maxPresetName}
                      value={newName}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        rename(e.target.value)
                        warn('')
                      }}
                    />
                    <button
                      type="submit"
                      className="action"
                      disabled={!newName.trim() || newName.trim() === label}
                    >
                      Save name
                    </button>
                    <button type="button" className="subtle" onClick={() => manage('preview')}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <p>
                      {mode === 'remove'
                        ? 'Remove “' +
                          label +
                          '” from saved displays? The current display stays unchanged.'
                        : 'Replace “' +
                          label +
                          '” with the current display? The previous settings will be lost.'}
                    </p>
                    <div className="df-buttons">
                      <button
                        autoFocus
                        type="button"
                        className="subtle"
                        onClick={() => manage('preview')}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="action"
                        onClick={() =>
                          edit(
                            { kind: mode, name: label },
                            mode === 'remove' ? 'Display preset removed.' : 'Display preset updated.',
                          )
                        }
                      >
                        {mode === 'remove' ? 'Remove preset' : 'Replace preset'}
                      </button>
                    </div>
                  </>
                )}
                {feedback}
              </section>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function DisplayPresets(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <details
      name="orbit-display-tools"
      className="dp-presets"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <PanelsTopLeft size={14} /> Display presets <ChevronDown size={14} />
      </summary>
      {open && <Editor {...props} key={props.source} />}
    </details>
  )
}
