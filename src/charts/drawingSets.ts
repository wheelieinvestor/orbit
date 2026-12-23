import type { Source } from '../../shared/model.ts'
import { setName } from './chartSets.ts'
import { readDrawings, type Drawing } from './settings.ts'
export interface DrawingSet {
  id: string
  name: string
  marks: Drawing[]
}
export const maxDrawingSets = 12
export function drawingSetKey(source: Source, symbol: string) {
  return 'orbit.charts.v1.' + source + '.drawings.' + symbol
}

export function readDrawingSets(input: unknown) {
  const result: DrawingSet[] = []
  if (!Array.isArray(input)) return result
  for (const row of input.slice(0, maxDrawingSets)) {
    const name = setName(row?.name)
    if (
      !name ||
      name.toLowerCase() === 'default' ||
      !Array.isArray(row.marks) ||
      typeof row.id !== 'string' ||
      !/^[a-f0-9-]{8,48}$/.test(row.id)
    )
      continue
    if (result.some((x) => x.name.toLowerCase() === name.toLowerCase() || x.id === row.id)) continue
    result.push({ id: row.id, name, marks: readDrawings(row.marks) })
  }
  return result
}
export interface DrawingHistory {
  back: Drawing[][]
  current: Drawing[]
  ahead: Drawing[][]
}
export function remember(history: DrawingHistory, next: Drawing[] | 'undo' | 'redo') {
  const { back, current, ahead } = history
  if (next === 'undo')
    return back.length
      ? { back: back.slice(0, -1), current: back.at(-1)!, ahead: [current, ...ahead] }
      : history
  if (next === 'redo')
    return ahead.length
      ? { back: [...back, current], current: ahead[0], ahead: ahead.slice(1) }
      : history
  const marks = readDrawings(next)
  if (marks.length !== next.length || JSON.stringify(marks) === JSON.stringify(current)) return history
  return { back: [...back.slice(-19), current], current: marks, ahead: [] }
}
