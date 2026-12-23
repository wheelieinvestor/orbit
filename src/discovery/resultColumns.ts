import { readSets, type ColumnSet } from '../lib/quoteColumns.ts'

export interface ResultScheme<T extends string> {
  fields: T[]
  presets: ColumnSet<T>[]
  nameOf: (key: T) => string
}

export const columnLimit = 18

export function parseResultColumns<T extends string>(raw: unknown, scheme: ResultScheme<T>) {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const valid = (keys: unknown): keys is T[] =>
    Array.isArray(keys) &&
    keys.length > 0 &&
    keys.length <= columnLimit &&
    keys.length === new Set(keys).size &&
    keys.every((k) => scheme.fields.includes(k))
  return {
    columns: valid(data.columns) ? data.columns : null,
    saved: readSets(data.saved, scheme.presets, valid),
  }
}

export function displayedColumns<T extends string>(order: T[], extras: T[], fields: T[]) {
  return [...new Set([...order, ...extras])].filter((k) => fields.includes(k))
}
