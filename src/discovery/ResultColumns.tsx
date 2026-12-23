import { useState } from 'react'
import { Columns3 } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { ColumnLibrary } from '../components/ColumnLibrary.tsx'
import { ColumnChooser } from '../components/ColumnChooser.tsx'
import { ephemeral } from '../lib/deviceStorage.ts'
import { columnLimit } from './resultColumns.ts'
import type { useResultColumns } from './useResultColumns.ts'

type Props<T extends string> = {
  name: string
  model: ReturnType<typeof useResultColumns<T>>
  info: string
}
export function ResultColumns<T extends string>(props: Props<T>) {
  const [editing, edit] = useState(false)
  const label = props.name + ' columns'
  return (
    <>
      <button
        type="button"
        onClick={() => edit(true)}
        aria-label={label}
        title={label}
        className="scan-column-trigger"
      >
        <Columns3 size={14} />
        <span className="dc-wide">Columns</span>
      </button>
      {props.model.failed && <small role="status">Column settings were not saved.</small>}
      {editing && <Editor key={props.model.scope} {...props} close={() => edit(false)} />}
    </>
  )
}

function Editor<T extends string>({ name, info, model, close }: Props<T> & { close: () => void }) {
  const { scheme, base, saved, save, failed, apply } = model
  const [draft, set] = useState(base)
  return (
    <Dialog title={name + ' columns'} wide close={close}>
      <div className="modal-body qc-editor">
        <ColumnLibrary
          columns={draft}
          defaults={scheme.presets}
          custom={saved}
          apply={set}
          save={save}
          failed={failed}
          hint={
            ephemeral ? 'Sets last for this connected page.' : 'Named sets are saved in this browser.'
          }
        />
        <ColumnChooser
          columns={draft}
          fields={scheme.fields}
          set={set}
          nameOf={scheme.nameOf}
          min={1}
          max={Math.min(scheme.fields.length, columnLimit)}
          hint={info}
          searchLabel="Find a scan column"
        />
        <div className="actions scan-column-actions">
          <button
            type="button"
            className="subtle"
            onClick={() => {
              apply(null)
              close()
            }}
          >
            Reset columns
          </button>
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="action"
            onClick={() => {
              apply(draft)
              close()
            }}
          >
            Apply columns
          </button>
        </div>
      </div>
    </Dialog>
  )
}
