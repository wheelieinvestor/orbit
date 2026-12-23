import { useMemo, useSyncExternalStore } from 'react'
import type { Bar, Source } from '../../shared/model.ts'
import { deviceStorage } from '../lib/deviceStorage.ts'
import type { StudyLabel } from './studyDisplay.ts'
import type { Frame } from './sessionClock.ts'
import { maxBars, maxLength, study, type PlotStroke } from './script.ts'

export const maxFormulas = 32
export interface Formula {
  id: string
  name: string
  code: string
  favorite: boolean
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9-]{1,48}$/.test(id)
export const validName = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} ._+%&()-]{0,39}$/u.test(name)
export function readLibrary(raw: string | null): Formula[] {
  if (!raw || raw.length > maxFormulas * (6 * maxLength + 500)) return []
  try {
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    const accepted: Formula[] = []
    for (const row of list.slice(0, maxFormulas)) {
      if (
        !row ||
        !validId(row.id) ||
        typeof row.name !== 'string' ||
        !validName(row.name) ||
        typeof row.code !== 'string' ||
        row.code.length > maxLength ||
        accepted.some((f) => f.id === row.id || f.name.toLowerCase() === row.name.toLowerCase())
      )
        continue
      try {
        study(row.code, [])
      } catch {
        continue
      }
      accepted.push({ id: row.id, name: row.name, code: row.code, favorite: row.favorite === true })
    }
    return accepted.sort(
      (a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name),
    )
  } catch {
    return []
  }
}
export function saveFormula(library: Formula[], item: Formula) {
  if (!validId(item.id) || !validName(item.name))
    throw Error('Start with a letter or number and use up to 40 characters.')
  if (library.some((f) => f.id !== item.id && f.name.toLowerCase() === item.name.toLowerCase()))
    throw Error('Choose another name or update the existing formula.')
  const rest = library.filter((f) => f.id !== item.id)
  if (rest.length >= maxFormulas) throw Error('Your library is full. Remove a formula to save another.')
  study(item.code, [])
  return [...rest, item]
}
const refresh = 'orbit:formulas'
function subscribe(change: () => void) {
  window.addEventListener(refresh, change)
  window.addEventListener('storage', change)
  return () => {
    window.removeEventListener(refresh, change)
    window.removeEventListener('storage', change)
  }
}
export function useFormulas(source: Source) {
  const key = 'current:v1:formulas:' + source
  function snapshot() {
    try {
      return deviceStorage().getItem(key)
    } catch {
      return null
    }
  }
  const raw = useSyncExternalStore(subscribe, snapshot)
  const formulas = useMemo(() => readLibrary(raw), [raw])
  function update(items: Formula[]) {
    if (snapshot() !== raw) throw Error('The library changed. Reopen it before saving.')
    try {
      deviceStorage().setItem(key, JSON.stringify(items))
      window.dispatchEvent(new Event(refresh))
    } catch {
      throw Error('Unable to save. Check available browser storage.')
    }
  }
  return { formulas, update }
}
export const formulaColors = ['#efbf47', '#ae8bf5', '#44beba']
export type FormulaGroup = {
  id: 'formula-upper' | 'formula-lower'
  name: string
  labels?: StudyLabel[]
  advanced?: boolean
  lines: {
    values: Float64Array
    color: string
    title: string
    stroke?: PlotStroke
    hideTitle?: boolean
  }[]
}
export function formulaGroup(
  formula: Formula | undefined,
  bars: Bar[],
  placement: 'auto' | 'price' | 'lower' = 'auto',
  frame?: Frame,
): FormulaGroup | null {
  if (!formula) return null
  const visible = bars.slice(-maxBars)
  const result = study(formula.code, visible, frame)
  const plots = result.plots
    .map((p, index) => ({ ...p, color: p.color ?? formulaColors[index] }))
    .filter((p) => !p.hidden)
  const labels = result.display?.labels
  if (!plots.length && !labels?.length) return null
  const lower =
    plots.length > 0 &&
    (placement === 'lower' ||
      (placement === 'auto' &&
        (result.pane === 'lower' ||
          (!result.pane && result.plots.length === 1 && result.plots[0].name === 'scan'))))
  return {
    id: lower ? 'formula-lower' : 'formula-upper',
    name: formula.name,
    ...(labels?.length ? { labels } : {}),
    ...(result.display?.clouds.length ||
    result.display?.markers.length ||
    result.display?.background ||
    result.display?.chartType ||
    result.display?.hidePrice ||
    result.display?.priceColor ||
    plots.some((p) => p.painting || p.valueColor || p.approximate)
      ? { advanced: true }
      : {}),
    lines: plots.map((p) => {
      const values = new Float64Array(bars.length).fill(NaN)
      values.set(p.values, bars.length - visible.length)
      return {
        values,
        color: p.color,
        ...(p.hideTitle ? { hideTitle: true } : {}),
        title: p.name,
        ...(p.width || p.pattern ? { stroke: { width: p.width, pattern: p.pattern } } : {}),
      }
    }),
  }
}
