import { useState } from 'react'
import {
  BookOpen,
  Search,
  Home,
  Keyboard,
  Mail,
  Rows3,
  PanelsLeftBottom,
  Columns2,
  ListOrdered,
  LayoutGrid,
  Maximize,
  PanelsTopLeft,
  Save,
  Trash2,
  ChevronDown,
} from 'lucide-react'
import { type Workspace, defaultWorkspace, parseWorkspace, useStored } from '../lib/store.ts'
import { Dialog, Menu, Item, IconButton } from './Core.tsx'

type LayoutState = Pick<
  Workspace,
  | 'docks'
  | 'layout'
  | 'sidebar'
  | 'sideWidth'
  | 'bottom'
  | 'ticket'
  | 'dense'
  | 'panes'
  | 'ladder'
  | 'group'
  | 'links'
  | 'symbol'
  | 'sizes'
  | 'benchmark'
  | 'classic'
  | 'columns'
  | 'sort'
>
function snapshot(w: Workspace): LayoutState {
  const {
    docks,
    layout,
    sidebar,
    sideWidth,
    bottom,
    ticket,
    dense,
    panes,
    ladder,
    group,
    links,
    symbol,
    sizes,
    benchmark,
    classic,
    columns,
    sort,
  } = w
  return {
    docks,
    layout,
    sidebar,
    sideWidth,
    bottom,
    ticket,
    dense,
    panes,
    ladder,
    group,
    links,
    symbol,
    sizes,
    benchmark,
    classic,
    columns,
    sort,
  }
}
type Saved = { name: string; data: LayoutState }
function decode(input: unknown): Saved[] {
  return Array.isArray(input)
    ? input
        .slice(0, 16)
        .filter((item) => typeof item?.name === 'string' && item.name.length <= 30 && item?.data)
        .map((item) => ({ name: item.name, data: snapshot(parseWorkspace(item.data)) }))
    : []
}
export function Presets({
  findTool,
  showGuide,
  overview,
  customize,
  w,
  patch,
  arrange,
  manager,
  showMessages,
  editHeader,
  orderGadget,
  focus,
  onFocus,
}: {
  findTool: () => void
  showGuide: () => void
  overview: () => void
  customize: () => void
  arrange: () => void
  manager: () => void
  showMessages: () => void
  editHeader: () => void
  orderGadget: () => void
  focus: boolean
  onFocus: () => void
  w: Workspace
  patch: (p: Partial<Workspace>, reveal?: 'ticket') => void
}) {
  const [saved, setSaved, failed] = useStored('layouts', decode)
  const [action, show] = useState<string | null>(null)
  const [name, setName] = useState('')
  const preset = snapshot({ ...defaultWorkspace(), classic: w.classic })
  const choices: [string, typeof LayoutGrid, Partial<LayoutState>, 'ticket'?][] = [
    ['Trading desk', PanelsTopLeft, preset],
    [
      'Classic desktop',
      Rows3,
      {
        ...preset,
        classic: true,
        dense: true,
        layout: 'Three stacked',
        bottom: false,
        ladder: true,
        panes: [
          { group: 0, interval: '1m', session: 'regular', pinned: null },
          { group: 0, interval: '5m', session: 'regular', pinned: null },
          { group: 0, interval: '1d', session: 'regular', pinned: null },
          ...preset.panes.slice(3),
        ],
      },
    ],
    [
      'Active Trader',
      ListOrdered,
      { ...preset, layout: 'Stacked', bottom: false, ticket: true, ladder: true },
      'ticket',
    ],
    ['Chart grid', LayoutGrid, { ...preset, layout: 'Four charts', bottom: false, ticket: false }],
    ['Multi-timeframe', Columns2, { ...preset, layout: 'Side by side', ticket: false }],
    ['Focus', Maximize, { ...preset, sidebar: false, bottom: false, ticket: false }],
  ]
  return (
    <>
      <Menu
        label="Workspaces"
        className="workspaces"
        width={230}
        button={
          <>
            <PanelsTopLeft size={16} />
            <span>Workspace</span>
            <ChevronDown size={13} />
          </>
        }
      >
        {(close) => (
          <>
            <Item
              onClick={() => {
                close()
                findTool()
              }}
            >
              <Search size={15} />
              Find a tool
            </Item>
            <Item
              onClick={() => {
                close()
                showGuide()
              }}
            >
              <BookOpen size={15} /> Workstation guide
            </Item>
            <Item
              onClick={() => {
                close()
                overview()
              }}
            >
              <Home size={15} />
              Overview
            </Item>
            <Item
              onClick={() => {
                close()
                customize()
              }}
            >
              <Keyboard size={15} />
              Navigation &amp; hot keys
            </Item>
            <Item
              onClick={() => {
                close()
                arrange()
              }}
            >
              <PanelsLeftBottom size={15} />
              Arrange panels…
            </Item>
            <Item
              onClick={() => {
                close()
                showMessages()
              }}
            >
              <Mail size={15} /> Message Center
            </Item>
            <Item
              onClick={() => {
                close()
                editHeader()
              }}
            >
              <ListOrdered size={15} />
              Header quotes…
            </Item>
            <Item
              onClick={() => {
                close()
                manager()
              }}
            >
              <PanelsTopLeft size={15} /> Window manager…
            </Item>
            <Item
              onClick={() => {
                close()
                orderGadget()
              }}
            >
              <ListOrdered size={15} /> Order gadget
            </Item>
            <Item
              onClick={() => {
                close()
                onFocus()
              }}
            >
              <Maximize size={15} />
              {focus ? 'Restore panels' : 'Hide side panels'}
            </Item>
            <hr />
            <span className="menu-label">Preset layouts</span>
            {choices.map(([name, Icon, data, reveal]) => (
              <Item
                key={name}
                onClick={() => {
                  patch(
                    { ...data, symbol: w.symbol, columns: w.columns, sort: w.sort, tab: 'Charts' },
                    reveal,
                  )
                  close()
                }}
              >
                <Icon size={15} />
                {name}
              </Item>
            ))}
            {saved.length > 0 && (
              <>
                <hr />
                <span className="menu-label">Saved layouts</span>
              </>
            )}
            {saved.map((l) => (
              <div className="saved-layout" key={l.name}>
                <Item
                  onClick={() => {
                    patch({ ...l.data, tab: 'Charts' })
                    close()
                  }}
                >
                  {l.name}
                </Item>
                <IconButton
                  label={'Delete ' + l.name}
                  onClick={() => {
                    show(l.name)
                    close()
                  }}
                >
                  <Trash2 size={13} />
                </IconButton>
              </div>
            ))}
            <hr />
            <Item
              disabled={saved.length >= 16}
              onClick={() => {
                setName('')
                show('')
                close()
              }}
            >
              <Save size={15} />
              Save current layout
            </Item>
            {failed && <div className="mini-note">Browser storage is unavailable.</div>}
          </>
        )}
      </Menu>
      {action !== null && (
        <Dialog title={action ? 'Delete layout?' : 'Save chart layout'} close={() => show(null)}>
          {action ? (
            <div className="modal-body">
              <p>Remove the saved layout “{action}”?</p>
              <div className="actions">
                <button className="subtle" onClick={() => show(null)}>
                  Cancel
                </button>
                <button
                  className="action danger"
                  onClick={() => {
                    setSaved(saved.filter((x) => x.name !== action))
                    show(null)
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <form
              className="modal-body"
              onSubmit={(e) => {
                e.preventDefault()
                if (
                  name.trim() &&
                  !saved.some((x) => x.name.toLowerCase() === name.trim().toLowerCase())
                ) {
                  setSaved([...saved, { name: name.trim(), data: snapshot(w) }])
                  show(null)
                }
              }}
            >
              <label className="field">
                Layout name
                <input
                  data-focus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={30}
                  placeholder="Morning charts"
                />
              </label>
              <p className="mini-note">
                Save panel sizes, colors, density, quote columns, timeframes, link groups, selected and
                pinned symbols. Studies and drawings are saved separately for each chart.
              </p>
              <div className="actions">
                <button className="subtle" type="button" onClick={() => show(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="action"
                  disabled={
                    !name.trim() || saved.some((x) => x.name.toLowerCase() === name.trim().toLowerCase())
                  }
                >
                  Save layout
                </button>
              </div>
            </form>
          )}
        </Dialog>
      )}
    </>
  )
}
