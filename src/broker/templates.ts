import { canonical, invalidDraft, type PaperDraft } from './engine.ts'
import { orderNames } from './presentation.ts'

export interface TicketTemplate {
  name: string
  draft: PaperDraft
}
export interface TicketPreferences {
  size: number
  increment: number
  type: PaperDraft['type']
  tif: 'day' | 'gtc'
  templates: TicketTemplate[]
}
export const MAX_TEMPLATES = 24
export function sizeOK(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 99_999_999
}
export function templateName(name: unknown): string {
  return typeof name === 'string' && name.trim().length <= 38 && !/[\p{Cc}\p{Cf}]/u.test(name)
    ? name.trim()
    : ''
}
export function readPreferences(value: unknown): TicketPreferences {
  const inData = (typeof value === 'object' && value ? value : {}) as Partial<TicketPreferences>
  const templates: TicketTemplate[] = []
  if (Array.isArray(inData.templates))
    for (const item of inData.templates.slice(0, MAX_TEMPLATES)) {
      const name = templateName(item?.name)
      if (
        !name ||
        invalidDraft(item.draft) ||
        !sizeOK(item.draft.quantity) ||
        templates.some(
          (t) => t.draft.symbol === item.draft.symbol && t.name.toLowerCase() === name.toLowerCase(),
        )
      )
        continue
      templates.push({ name, draft: canonical(item.draft) })
    }
  return {
    size: sizeOK(inData.size) ? inData.size : 10,
    increment: sizeOK(inData.increment) ? inData.increment : 1,
    type:
      typeof inData.type === 'string' && Object.hasOwn(orderNames, inData.type) ? inData.type : 'market',
    tif: inData.tif === 'day' ? 'day' : 'gtc',
    templates,
  }
}
export interface ExitFields {
  quantity: string
  target: string
  stop: string
}
export const exitLevels = (draft: PaperDraft): ExitFields[] =>
  (draft.bracket ?? []).map(({ quantity, target, stop }) => ({
    quantity: String(quantity),
    target: String(target),
    stop: String(stop),
  }))
export const allocate = (rows: ExitFields[], qty: number) =>
  rows.map((row, i) => ({
    ...row,
    quantity: String(Math.floor(qty / rows.length) + (i < qty % rows.length ? 1 : 0)),
  }))
