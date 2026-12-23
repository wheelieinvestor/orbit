import { Link2, Link2Off } from 'lucide-react'
import { groupSymbol, groups, type Link, type Workspace } from '../lib/store.ts'
import { Item, Menu } from './Core.tsx'

export function GroupPicker({
  w,
  chart,
  onChange,
}: {
  w: Workspace
  chart?: number
  onChange: (group: Link) => void
}) {
  const pane = chart === undefined ? undefined : w.panes[chart]
  const id = pane?.group ?? w.group
  const label = chart === undefined ? 'Active symbol group' : 'Chart ' + (chart + 1) + ' link group'
  return (
    <Menu
      label={label}
      className={'group-link link-color-' + (pane?.pinned ? 'pinned' : id)}
      align="left"
      width={222}
      button={pane?.pinned ? <Link2Off size={11} /> : id + 1}
    >
      {(close) => (
        <>
          <span className="menu-label">{label}</span>
          {groups.map((g) => (
            <Item
              key={g}
              current={!pane?.pinned && g === id}
              onClick={() => {
                onChange(g)
                close()
              }}
            >
              <b className={'group-link link-color-' + g}>{g + 1}</b>
              {groupSymbol(w, g)}
              {g === w.group && (
                <span className="link-current">
                  <Link2 size={13} /> Active
                </span>
              )}
            </Item>
          ))}
          <p className="link-explainer">
            {pane
              ? 'Choose a group to follow its symbol. Pin a chart to keep its symbol fixed.'
              : 'Search and watchlist selections update charts with the same number.'}
          </p>
        </>
      )}
    </Menu>
  )
}
