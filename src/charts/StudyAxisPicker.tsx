import type { Settings } from './settings.ts'
import { axisOptions, type AxisId } from './studyAxis.ts'

export function StudyAxisPicker({
  settings,
  value,
  select,
  priced,
}: {
  settings: Settings
  value?: AxisId
  select: (id?: AxisId) => void
  priced: boolean
}) {
  const list = axisOptions(settings)
  return (
    <div className="ct-axis-study">
      <label>
        Left axis study
        <select
          aria-label="Left axis study"
          disabled={!priced || !list.length}
          value={value ?? ''}
          onChange={(event) => select(list.find((item) => item.id === event.target.value)?.id)}
        >
          <option value="">None</option>
          {list.map(({ id, label, hidden }) => (
            <option key={id} value={id}>
              {label}
              {hidden ? ' · Hidden' : ''}
            </option>
          ))}
        </select>
      </label>
      <p className="ct-chart-fineprint">
        {!priced
          ? 'Turn on Price axis in Appearance first.'
          : !list.length
            ? 'Add a study to choose an independent scale.'
            : 'One study can share the price pane with its own upright, linear scale.'}
      </p>
    </div>
  )
}
