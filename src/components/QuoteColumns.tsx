import { useState } from 'react'
import { ColumnLibrary } from './ColumnLibrary.tsx'
import { ColumnChooser } from './ColumnChooser.tsx'
import type { Source } from '../../shared/model.ts'
import { quoteFields, useStored, type WatchField } from '../lib/store.ts'
import { defaults, maxColumns, readColumnSets } from '../lib/quoteColumns.ts'
import { fieldName } from '../lib/watchlists.ts'
import { Dialog } from './Core.tsx'
import './quote-columns.css'

// Keep the sidebar and full quote table on one named-set library. It is read
// when either editor opens. Linked sessions use the existing memory-only store.
export function ColumnSets({
  source,
  columns,
  apply,
  sidebar = false,
}: {
  source: Source
  columns: WatchField[]
  apply: (columns: WatchField[]) => void
  sidebar?: boolean
}) {
  const [custom, save, failed] = useStored('quote-column-sets.' + source, readColumnSets)
  return (
    <ColumnLibrary
      columns={columns}
      defaults={defaults}
      custom={custom}
      apply={apply}
      save={save}
      failed={failed}
      sidebar={sidebar}
      hint={
        sidebar
          ? 'The sidebar uses the first two columns of each set.'
          : source !== 'demo'
            ? 'Named sets last for this connected page.'
            : 'Named sets are available in the sidebar and Quotes.'
      }
    />
  )
}

export function QuoteColumns({
  source,
  initial,
  closed,
  apply,
  close,
}: {
  source: Source
  initial: WatchField[]
  closed: boolean
  apply: (fields: WatchField[]) => void
  close: () => void
}) {
  const [columns, set] = useState(initial)
  return (
    <Dialog title="Quote columns" wide close={close}>
      <div className="modal-body qc-editor">
        <ColumnSets source={source} columns={columns} apply={set} />
        <ColumnChooser
          columns={columns}
          set={set}
          fields={quoteFields}
          nameOf={(k) => fieldName(k, closed)}
          min={2}
          max={maxColumns}
          hint="Choose 2–12 fields. Compact view uses the first two."
          searchLabel="Find a quote column"
        />
        <div className="actions">
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button type="button" className="action" onClick={() => apply(columns)}>
            Apply columns
          </button>
        </div>
      </div>
    </Dialog>
  )
}
