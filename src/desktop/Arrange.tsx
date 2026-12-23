import { useState } from 'react'
import { ArrowLeftRight, RotateCcw, Check, PanelLeft, PanelRight } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import type { Workspace } from '../lib/store.ts'
import { defaultDocks, fitPanels, type DockSettings } from './docks.ts'
function Options<T extends string>({
  choices,
  value,
  choose,
  label,
}: {
  choices: readonly (readonly [T, string])[]
  value: T
  choose: (v: T) => void
  label: string
}) {
  return (
    <div className="dock-row">
      <span>{label}</span>
      <div role="group" aria-label={label}>
        {choices.map(([key, title]) => (
          <button key={key} aria-pressed={value === key} onClick={() => choose(key)}>
            {title}
          </button>
        ))}
      </div>
    </div>
  )
}
type Config = Pick<Workspace, 'docks' | 'sidebar' | 'ticket' | 'sideWidth'>
const standard: Config = { docks: defaultDocks(), sideWidth: 268, sidebar: true, ticket: true }
export function Arrange({
  w,
  apply,
  close,
  width,
  height,
}: {
  w: Workspace
  apply: (v: Config) => void
  close: () => void
  width: number
  height: number
}) {
  const [config, set] = useState<Config>(() => ({
    docks: w.docks,
    sidebar: w.sidebar,
    sideWidth: w.sideWidth,
    ticket: w.ticket,
  }))
  const { docks, sidebar, sideWidth, ticket } = config
  const update = (v: Partial<Config>) => set((old) => ({ ...old, ...v }))
  const dock = (v: Partial<DockSettings>) => update({ docks: { ...docks, ...v } })
  const right = docks.watchSide === 'right'
  const fit = fitPanels({
    width,
    height,
    watchWidth: sideWidth,
    showWatch: sidebar,
    wideContent: false,
    flex: false,
    focus: false,
    docks,
  })
  const showList = sidebar && !fit.railOverlay,
    showTicket = ticket && !fit.overlayTicket
  const span = width - (showList ? fit.railWidth : 0) - (showTicket ? fit.ticketWidth : 0)
  return (
    <Dialog title="Arrange panels" close={close}>
      <div className="modal-body dock-controls">
        <div className="dock-diagram" data-side={docks.watchSide} aria-hidden="true">
          {fit.ribbon && <div className="dock-strip" />}
          <div className="dock-grid">
            {showList && (
              <span style={{ flex: fit.railWidth }}>
                <PanelLeft size={14} />
                List
              </span>
            )}
            <div className="dock-center" style={{ flex: span }}>
              <div>
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              Charts
            </div>
            {showTicket && (
              <span style={{ flex: fit.ticketWidth }}>
                <PanelRight size={14} />
                Ticket
              </span>
            )}
          </div>
        </div>
        <div className="dock-overview">
          <b>
            {width} × {height} px
          </b>
          <span>Chart area · {Math.round(span)} px wide</span>
        </div>
        <Options
          label="Watchlist side"
          choices={[
            ['left', 'Left'],
            ['right', 'Right'],
          ]}
          value={docks.watchSide}
          choose={(watchSide) => dock({ watchSide })}
        />
        <Options
          label="Order entry"
          choices={[
            ['auto', 'Dock if it fits'],
            ['overlay', 'Drawer'],
          ]}
          value={docks.ticket}
          choose={(v) => dock({ ticket: v })}
        />
        <div className="dock-row">
          <label>
            <input
              type="checkbox"
              checked={sidebar}
              onChange={(e) => update({ sidebar: e.target.checked })}
            />{' '}
            Watchlist
          </label>
          <input
            type="range"
            aria-label="Preferred watchlist width"
            min={228}
            max={430}
            value={Math.round(sideWidth)}
            onChange={(e) => update({ sideWidth: Number(e.target.value) })}
          />
          <output>{Math.round(sideWidth)} px</output>
        </div>
        <div className="dock-row">
          <label>
            <input
              type="checkbox"
              checked={ticket}
              onChange={(e) => update({ ticket: e.target.checked })}
            />{' '}
            Chart ticket
          </label>
          <input
            type="range"
            aria-label="Preferred ticket width"
            min={252}
            max={492}
            value={docks.ticketWidth || fit.ticketWidth}
            onChange={(e) => dock({ ticketWidth: Number(e.target.value) })}
          />
          <output>{docks.ticketWidth ? docks.ticketWidth + ' px' : 'Auto'}</output>
        </div>
        <button className="dock-flip" onClick={() => dock({ watchSide: right ? 'left' : 'right' })}>
          <ArrowLeftRight size={13} /> Swap sides
        </button>
        <Options
          label="Benchmark strip"
          choices={[
            ['auto', 'Auto'],
            ['on', 'Show'],
            ['off', 'Hide'],
          ]}
          value={docks.ribbon}
          choose={(ribbon) => dock({ ribbon })}
        />
        <Options
          label="Toolbar spacing"
          choices={[
            ['auto', 'Auto'],
            ['tight', 'Compact'],
            ['relaxed', 'Roomy'],
          ]}
          value={docks.density}
          choose={(density) => dock({ density })}
        />
        <p>
          These are your preferred sizes for Charts. Panels open in drawers on narrow screens. Drag a
          docked edge or use the arrow keys to resize it. Double-click to reset.
        </p>
        <div className="actions">
          <button className="subtle" onClick={() => set(standard)}>
            <RotateCcw size={13} /> Defaults
          </button>
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button
            className="action"
            onClick={() => {
              apply(config)
              close()
            }}
          >
            <Check size={14} /> Apply layout
          </button>
        </div>
      </div>
    </Dialog>
  )
}
