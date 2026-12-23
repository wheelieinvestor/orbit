import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { ephemeral } from '../lib/deviceStorage.ts'
import { useStored } from '../lib/store.ts'
import type { Source } from '../../shared/model.ts'
import { ColumnLibrary } from '../components/ColumnLibrary.tsx'
import {
  columnTips,
  defaultColumns,
  basicColumns,
  positionHead,
  paperSets,
  readPaperSets,
  type PositionColumn,
} from './positionColumns.ts'

export function PositionColumnsDialog({
  current,
  source,
  compact,
  apply,
  close,
}: {
  current: PositionColumn[]
  source: Source
  compact: boolean
  apply: (columns: PositionColumn[]) => void
  close: () => void
}) {
  const [draft, setDraft] = useState(current)
  const [custom, save, failed] = useStored('paper.column-sets.' + source, readPaperSets)
  const fields = Object.keys(positionHead) as PositionColumn[]
  const move = (index: number, offset: number) => {
    const next = [...draft]
    const [field] = next.splice(index, 1)
    next.splice(index + offset, 0, field)
    setDraft(next)
  }
  return (
    <Dialog title="Paper position columns" close={close}>
      <div className="modal-body paper-columns">
        <p>
          Symbol stays first. Select and arrange the other columns.
          {ephemeral
            ? ' Changes last until you reload this desk.'
            : ' Changes are saved in this browser.'}
        </p>
        <ColumnLibrary
          columns={draft}
          defaults={paperSets}
          custom={custom}
          apply={setDraft}
          save={save}
          failed={failed}
          hint="Sets are shared by paper positions in Monitor, Charts and Active Trader."
        />
        <div className="paper-column-list">
          {[...draft, ...fields.filter((k) => !draft.includes(k))].map((key, index) => {
            const checked = index < draft.length
            const name = positionHead[key]
            return (
              <div key={key} title={columnTips[key]}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setDraft(checked ? draft.filter((v) => v !== key) : [...draft, key])}
                  />
                  {name}
                </label>
                {checked && (
                  <>
                    <IconButton
                      label={'Move ' + name + ' up'}
                      disabled={!index}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp size={14} />
                    </IconButton>
                    <IconButton
                      label={'Move ' + name + ' down'}
                      disabled={index === draft.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={14} />
                    </IconButton>
                  </>
                )}
              </div>
            )
          })}
        </div>
        <p>
          {draft.length
            ? 'Open P/L % uses the cost of remaining shares. Realized P/L covers the current holding period.'
            : 'Choose at least one column.'}
        </p>
        <div className="actions">
          <button
            type="button"
            className="subtle"
            onClick={() => setDraft(compact ? basicColumns : defaultColumns)}
          >
            Defaults
          </button>
          <button type="button" className="subtle" onClick={close}>
            Back
          </button>
          <button type="button" className="action" disabled={!draft.length} onClick={() => apply(draft)}>
            Apply columns
          </button>
        </div>
      </div>
    </Dialog>
  )
}
