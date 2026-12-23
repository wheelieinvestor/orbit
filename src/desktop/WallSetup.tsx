import { useState } from 'react'
import { Dialog } from '../components/Core.tsx'
import { groups, groupSymbol, type Pane, type Workspace } from '../lib/store.ts'
import { isSymbol, intervals } from '../../shared/symbols.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { fillWall, type Wall, type WallLibrary, wallConfig, maxColumns, maxRows } from './wallModel.ts'
export function WallSetup({
  w,
  initial,
  apply,
  close,
}: {
  w: Workspace
  initial: WallLibrary
  apply: (book: WallLibrary) => void
  close: () => void
}) {
  const [layout, set] = useState(initial.active)
  const [saved, replace] = useState(initial.saved)
  const [list, pick] = useState(w.activeList)
  const [name, rename] = useState('')
  const [note, notify] = useState('')
  const [current, choose] = useState('')
  const n = layout.rows * layout.columns
  const visible = layout.tiles.slice(0, n)
  const invalid = layout.tiles.findIndex((t) => t.pinned !== null && !isSymbol(t.pinned))
  const valid = invalid === -1
  const nameOK = name.trim() && !saved.some((s) => s.name.toLowerCase() === name.trim().toLowerCase())
  const patch = (i: number, values: Partial<Pane>) =>
    set({ ...layout, tiles: layout.tiles.map((t, k) => (i === k ? { ...t, ...values } : t)) })
  // Storage normalization must not turn an unfinished pin into a group link.
  const resize = (change: Partial<Omit<Wall, 'tiles'>>) =>
    set((old) => ({ ...wallConfig({ ...old, ...change }), tiles: old.tiles }))
  function move(i: number, j: number) {
    const tiles = layout.tiles.slice()
    ;[tiles[i], tiles[j]] = [tiles[j], tiles[i]]
    set({ ...layout, tiles })
  }
  return (
    <Dialog title="Chart grid setup" wide close={close}>
      <section className="cw-setup">
        <div className="cw-tools">
          <label>
            Columns
            <select
              aria-label="Grid columns"
              value={layout.columns}
              onChange={(e) => resize({ columns: +e.target.value })}
            >
              {Array.from({ length: maxColumns }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
          <label>
            Rows
            <select
              aria-label="Grid rows"
              value={layout.rows}
              onChange={(e) => resize({ rows: +e.target.value })}
            >
              {Array.from({ length: maxRows }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
          <b>{n} charts</b>
          <button onClick={() => resize({ widths: [], heights: [] })}>Equal sizes</button>
        </div>
        <div className="cw-tools">
          <label>
            Fill from
            <select aria-label="Fill grid from" value={list} onChange={(e) => pick(e.target.value)}>
              <option value="">All watchlists</option>
              {w.watchlists.map((l) => (
                <option key={l.name}>{l.name}</option>
              ))}
            </select>
          </label>
          <button
            onClick={() => {
              const symbols = list
                ? (w.watchlists.find((l) => l.name === list)?.symbols ?? [])
                : [...new Set(w.watchlists.flatMap((l) => l.symbols))]
              set(fillWall(layout, symbols))
              notify(
                'Pinned ' + Math.min(n, symbols.length) + ' symbols. Remaining tiles are unchanged.',
              )
            }}
          >
            Fill tiles
          </button>
          <label>
            Set all
            <select
              aria-label="All grid intervals"
              value=""
              onChange={(e) =>
                set({
                  ...layout,
                  tiles: layout.tiles.map((t, i) =>
                    i < n ? { ...t, interval: e.target.value as Pane['interval'] } : t,
                  ),
                })
              }
            >
              <option disabled value="">
                Interval…
              </option>
              {intervals.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="cw-list">
          {visible.map((tile, i) => (
            <div className="cw-setup-row" key={i}>
              <b>{i + 1}</b>
              <select
                aria-label={'Tile ' + (i + 1) + ' symbol mode'}
                value={tile.pinned === null ? String(tile.group) : 'pin'}
                onChange={(e) => {
                  const group = groups.find((g) => String(g) === e.target.value)
                  patch(i, group === undefined ? { pinned: w.symbol } : { group, pinned: null })
                }}
              >
                <option value="pin">Pinned</option>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    Group {g + 1} · {groupSymbol(w, g)}
                  </option>
                ))}
              </select>
              <input
                aria-label={'Tile ' + (i + 1) + ' ticker'}
                autoComplete="off"
                maxLength={15}
                spellCheck={false}
                value={tile.pinned ?? groupSymbol(w, tile.group)}
                disabled={tile.pinned === null}
                aria-invalid={tile.pinned !== null && !isSymbol(tile.pinned)}
                onChange={(e) => patch(i, { pinned: e.target.value.trim().toUpperCase() })}
              />
              <select
                aria-label={'Tile ' + (i + 1) + ' interval'}
                value={tile.interval}
                onChange={(e) => patch(i, { interval: e.target.value as Pane['interval'] })}
              >
                {intervals.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <div>
                <button
                  disabled={!i}
                  aria-label={'Move tile ' + (i + 1) + ' earlier'}
                  onClick={() => move(i, i - 1)}
                >
                  ↑
                </button>
                <button
                  disabled={i === n - 1}
                  aria-label={'Move tile ' + (i + 1) + ' later'}
                  onClick={() => move(i, i + 1)}
                >
                  ↓
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="cw-tools">
          <input
            aria-label="Grid name"
            placeholder="Name this grid"
            maxLength={32}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            disabled={!nameOK || !valid || saved.length >= 12}
            onClick={() => {
              const label = name.trim()
              replace([...saved, { name: label, config: layout }])
              choose(label)
              rename('')
              notify('Select Apply grid to keep this layout.')
            }}
          >
            Save a copy
          </button>
          {!!saved.length && (
            <>
              <select
                aria-label="Saved chart grids"
                value={current}
                onChange={(e) => choose(e.target.value)}
              >
                <option disabled value="">
                  Saved grids…
                </option>
                {saved.map((item) => (
                  <option key={item.name}>{item.name}</option>
                ))}
              </select>
              <button
                disabled={!current}
                onClick={() => {
                  set(saved.find((s) => s.name === current)!.config)
                  notify('Loaded ' + current + '. Apply to use this layout.')
                }}
              >
                Load
              </button>
              <button
                disabled={!current}
                onClick={() => {
                  replace(saved.filter((s) => s.name !== current))
                  choose('')
                  notify('Grid removed. Cancel to undo.')
                }}
              >
                Remove
              </button>
            </>
          )}
        </div>
        <p>
          {ephemeral ? 'Session only' : 'Saved in this browser'} · Grid names store symbols, link groups,
          intervals and sizes. Studies and style stay with the tile number.{' '}
        </p>
        {invalid >= n ? (
          <span role="alert">
            Check the ticker in hidden tile {invalid + 1}.{' '}
            <button
              type="button"
              onClick={() => {
                const columns = Math.max(layout.columns, Math.ceil((invalid + 1) / maxRows))
                resize({ columns, rows: Math.ceil((invalid + 1) / columns) })
              }}
            >
              Show tile {invalid + 1}
            </button>
          </span>
        ) : !valid ? (
          <span role="alert">Check the marked symbols.</span>
        ) : (
          note && <span role="status">{note}</span>
        )}
        <div className="cw-buttons">
          <button onClick={close}>Cancel</button>
          <button
            className="action"
            disabled={!valid}
            onClick={() => apply({ active: wallConfig(layout), saved })}
          >
            Apply grid
          </button>
        </div>
      </section>
    </Dialog>
  )
}
