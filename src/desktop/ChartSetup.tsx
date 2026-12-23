import { useState } from 'react'
import { Maximize2, Minimize2, RotateCcw } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { intervals, isSymbol, supportsExtended } from '../../shared/symbols.ts'
import { groups, groupSymbol, panelSymbol, type Pane, type Workspace } from '../lib/store.ts'
import { availableShapes, chartCounts, planCharts, shapeNames, type Orientation } from './chartLayout.ts'

interface SetupProps {
  w: Workspace
  choice: Orientation
  expanded: number | null
  apply: (panes: Pane[], orientation: Orientation, reset: boolean, focus: number | null) => void
  close: () => void
}
export function ChartSetup({ w, choice, expanded, apply, close }: SetupProps) {
  const count = chartCounts[w.layout]
  const [arrange, setShape] = useState(choice)
  const [panes, edit] = useState(w.panes)
  const [equalize, reset] = useState(false)
  function change(index: number, patch: Partial<Pane>) {
    edit((old) => old.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }
  const shown = panes.slice(0, count)
  const invalid = shown.some((p) => p.pinned !== null && !isSymbol(p.pinned))
  const finish = (focus: number | null) => apply(panes, arrange, equalize, focus)
  return (
    <Dialog title="Chart setup" close={close} wide>
      <div className="modal-body cs-config">
        <div className="cs-config-title">
          <strong>{w.layout}</strong>
          <span>Choose a pane count in Chart layout.</span>
        </div>
        {count > 1 && (
          <div className="cs-choices" aria-label="Chart arrangement" role="group">
            {availableShapes(count).map((o) => {
              const layout = planCharts(
                w.layout,
                { orientation: o, bands: {} },
                { x: 50, y: 50 },
                { width: 1200, height: 850 },
              )
              return (
                <button key={o} aria-pressed={arrange === o} onClick={() => setShape(o)}>
                  <span className="cs-preview" aria-hidden="true">
                    {layout.panes.map((p, i) => (
                      <i
                        key={i}
                        style={{
                          left: (p.left / layout.width) * 100 + '%',
                          top: (p.top / layout.height) * 100 + '%',
                          width: (p.width / layout.width) * 100 + '%',
                          height: (p.height / layout.height) * 100 + '%',
                        }}
                      />
                    ))}
                  </span>
                  {shapeNames[o]}
                </button>
              )
            })}
          </div>
        )}
        <div className="cs-config-title">
          <strong>Chart symbols</strong>
          {count > 1 && (
            <button
              onClick={() =>
                edit((old) =>
                  old.map((p, i) => (i < count ? { ...p, pinned: null, group: w.group } : p)),
                )
              }
            >
              Link all to {w.symbol}
            </button>
          )}
        </div>
        <div className="cs-fields">
          {shown.map((pane, index) => {
            const label = 'Chart ' + (index + 1)
            const symbol = panelSymbol(w, pane)
            const extended = isSymbol(symbol) && supportsExtended(symbol, pane.interval)
            const note = extended
              ? undefined
              : 'Extended hours require an intraday chart and a supported symbol.'
            return (
              <div key={index}>
                <b>{index + 1}</b>
                <select
                  aria-label={label + ' symbol link'}
                  value={pane.pinned !== null ? 'pin' : pane.group}
                  onChange={(e) =>
                    change(
                      index,
                      e.target.value === 'pin'
                        ? { pinned: groupSymbol(w, pane.group) }
                        : { group: groups[Number(e.target.value)], pinned: null },
                    )
                  }
                >
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g + 1} · {groupSymbol(w, g)}
                    </option>
                  ))}
                  <option value="pin">Pinned</option>
                </select>
                <input
                  aria-label={label + ' pinned ticker'}
                  title="Type a symbol to pin this chart"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={symbol}
                  onFocus={(e) => e.target.select()}
                  maxLength={15}
                  aria-invalid={pane.pinned !== null && !isSymbol(pane.pinned)}
                  onChange={(e) => change(index, { pinned: e.target.value.trim().toUpperCase() })}
                />
                <select
                  aria-label={label + ' interval'}
                  value={pane.interval}
                  onChange={(e) =>
                    change(index, { interval: intervals.find((v) => v === e.target.value)! })
                  }
                >
                  {intervals.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <select
                  aria-label={label + ' session'}
                  disabled={!extended}
                  aria-description={note}
                  title={note}
                  value={extended ? pane.session : 'regular'}
                  onChange={(e) =>
                    change(index, { session: e.target.value === 'extended' ? 'extended' : 'regular' })
                  }
                >
                  <option value="regular">Regular</option>
                  <option value="extended" disabled={!extended}>
                    Extended
                  </option>
                </select>
                {count > 1 && (
                  <IconButton
                    label={expanded === index ? 'Restore all panes' : 'Maximize chart ' + (index + 1)}
                    disabled={invalid}
                    onClick={() => finish(expanded === index ? null : index)}
                  >
                    {expanded === index ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  </IconButton>
                )}
              </div>
            )
          })}
        </div>
        <p>
          {invalid
            ? 'Enter a valid ticker or choose a link group.'
            : 'Choose a link or pin a ticker. Extended hours apply to intraday charts of supported symbols. Drag dividers to resize or double-click to equalize.'}
        </p>
        <div className="actions">
          <button
            type="button"
            className="subtle cs-reset"
            aria-pressed={equalize}
            onClick={() => reset(!equalize)}
          >
            <RotateCcw size={13} />
            {equalize ? 'Sizes will reset' : 'Reset sizes'}
          </button>
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button className="action" disabled={invalid} onClick={() => finish(null)}>
            Apply setup
          </button>
        </div>
      </div>
    </Dialog>
  )
}
