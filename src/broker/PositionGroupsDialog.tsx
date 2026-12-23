import { useState } from 'react'
import { ArrowUp, ArrowDown, Trash2, SquarePen, Plus } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { groupIssue, editGroup, ungrouped, type Groups } from './positionGroups.ts'
export function PositionGroupsDialog({
  current,
  symbols,
  close,
  apply,
}: {
  current: Groups
  symbols: string[]
  close: () => void
  apply: (settings: Groups) => void
}) {
  const [draft, set] = useState(current)
  const [name, type] = useState('')
  const [previous, rename] = useState('')
  const [error, fail] = useState('')
  const [removing, ask] = useState('')
  const { names, assignments } = draft
  function change(next: Partial<Groups>) {
    set({ ...draft, ...next })
    fail('')
    ask('')
  }
  function select(n: string) {
    rename(n)
    type(n)
    fail('')
    ask('')
  }
  function save() {
    const next = name.trim()
    const issue = groupIssue(name, names, previous)
    if (issue) return fail(issue)
    if (previous) set(editGroup(draft, previous, next))
    else change({ mode: 'custom', names: [...names, next] })
    select('')
  }
  function move(i: number, step: number) {
    const names = [...draft.names]
    const [n] = names.splice(i, 1)
    names.splice(i + step, 0, n)
    change({ names })
  }
  return (
    <Dialog title="Position groups" close={close}>
      <div className="position-groups-editor">
        <p>Organize paper shares by symbol. Moving or removing a group never changes the positions.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <input
            aria-label="Position group name"
            placeholder="New group name"
            maxLength={32}
            value={name}
            onChange={(e) => {
              type(e.target.value)
              fail('')
            }}
          />
          <button className="subtle" type="submit">
            {previous ? <SquarePen size={14} /> : <Plus size={14} />}
            {previous ? 'Save name' : 'Add group'}
          </button>
          {previous && (
            <button type="button" className="subtle" onClick={() => select('')}>
              Cancel edit
            </button>
          )}
        </form>
        {error && <p role="alert">{error}</p>}
        {names.map((n, i) => (
          <div key={n} className="pg-line">
            <strong>{n}</strong>
            <IconButton label={'Move group ' + n + ' up'} disabled={!i} onClick={() => move(i, -1)}>
              <ArrowUp size={15} />
            </IconButton>
            <IconButton
              label={'Move group ' + n + ' down'}
              disabled={i === names.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown size={15} />
            </IconButton>
            <IconButton label={'Rename group ' + n} onClick={() => select(n)}>
              <SquarePen size={15} />
            </IconButton>
            {n === removing ? (
              <button
                className="subtle"
                onClick={() => {
                  set(editGroup(draft, n, null))
                  select('')
                }}
              >
                Confirm removal
              </button>
            ) : (
              <IconButton label={'Remove group ' + n} onClick={() => ask(n)}>
                <Trash2 size={15} />
              </IconButton>
            )}
          </div>
        ))}
        <h3>Open share positions</h3>
        {symbols.length ? (
          symbols.map((s) => (
            <label key={s} className="pg-line">
              <strong>{s}</strong>
              <select
                aria-label={'Group for ' + s}
                value={assignments[s] ?? ''}
                onChange={(e) => {
                  const next = { ...assignments }
                  if (e.target.value) next[s] = e.target.value
                  else delete next[s]
                  change({ mode: 'custom', assignments: next })
                }}
              >
                <option value="">{ungrouped}</option>
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          ))
        ) : (
          <p>Assign symbols after opening a paper position.</p>
        )}
        <label className="pg-line">
          Group positions by
          <select
            aria-label="Grouping mode"
            value={draft.mode}
            onChange={(e) => change({ mode: e.target.value as Groups['mode'] })}
          >
            <option value="none">No grouping</option>
            <option value="category">Market category</option>
            <option value="custom">My groups</option>
          </select>
        </label>
        <label className="pg-line">
          <input
            type="checkbox"
            checked={draft.ticks}
            onChange={(e) => change({ ticks: e.target.checked })}
          />
          Highlight last price changes
        </label>
        <footer>
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button className="action" disabled={!!name.trim() || !!previous} onClick={() => apply(draft)}>
            Apply groups
          </button>
        </footer>
      </div>
    </Dialog>
  )
}
