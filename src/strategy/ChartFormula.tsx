import { useMemo } from 'react'
import type { Bar, Source } from '../../shared/model.ts'
import { useStored } from '../lib/store.ts'
import { unitPrice } from '../lib/format.ts'
import { formulaGroup, useFormulas, type FormulaGroup } from './formulas.ts'
import type { Frame } from './sessionClock.ts'
import { ink } from './studyDisplay.ts'
import { study } from './script.ts'
import './chartFormula.css'

type Selection = { id: string; placement: 'auto' | 'price' | 'lower' }
function read(input: unknown): Selection {
  const raw = input as Partial<Selection> | null
  return {
    id: typeof raw?.id === 'string' && raw.id.length <= 48 ? raw.id : '',
    placement: raw?.placement === 'price' || raw?.placement === 'lower' ? raw.placement : 'auto',
  }
}
export function useChartFormula(source: Source, paneId: string, bars: Bar[], frame?: Frame) {
  const { formulas } = useFormulas(source)
  const [choice, select, failed] = useStored('formula-chart.' + source + '.' + paneId, read)
  const available = useMemo(
    () =>
      formulas.filter((f) => {
        const result = study(f.code, [])
        return result.plots.length || result.display?.hasLabels
      }),
    [formulas],
  )
  const selected = available.find((f) => f.id === choice.id)
  const formula = useMemo(
    () => formulaGroup(selected, bars, choice.placement, frame),
    [selected, bars, choice.placement, frame],
  )
  const control = (
    <div className="ct-formula-select">
      <label>
        My formulas
        <select
          aria-label="Chart formula"
          value={selected?.id ?? ''}
          onChange={(e) => select({ id: e.target.value, placement: 'auto' })}
        >
          <option value="">Off</option>
          {available.map((f) => (
            <option key={f.id} value={f.id}>
              {f.favorite ? '★ ' : ''}
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <label>
          Placement
          <select
            aria-label="Formula placement"
            value={choice.placement}
            onChange={(e) => select(read({ ...choice, placement: e.target.value }))}
          >
            <option value="auto">As written</option>
            <option value="price">On price</option>
            <option value="lower">Below price</option>
          </select>
        </label>
      )}
      {selected && !formula && <small>No visible plots or labels on this bar.</small>}
      {formula?.advanced && (
        <small>Charts shows lines and labels. Open Strategy Lab for drawings and painting styles.</small>
      )}
      {failed && <small>Couldn’t save this chart preference.</small>}
      {!available.length && <small>Save a script with a plot or label in Tools → Strategy Lab.</small>}
    </div>
  )
  return { formula, control }
}
export function FormulaValues({ group, index }: { group: FormulaGroup; index: number }) {
  return (
    <div className="ct-formula-values" aria-label="Chart formula values">
      <b>{group.name}</b>
      {group.labels?.map((item, k) => (
        <span
          key={k}
          className="ct-formula-label"
          style={{ backgroundColor: item.color, color: ink(item.color) }}
        >
          {item.text}
        </span>
      ))}
      {group.lines
        .filter((line) => !line.hideTitle)
        .map((line) => (
          <span key={line.title} style={{ color: line.color }}>
            {line.title} {unitPrice(line.values[index])}
          </span>
        ))}
    </div>
  )
}
