import type { Source } from '../../shared/model.ts'
import type { PaperDraft } from './engine.ts'
import type { ExitFields } from './templates.ts'

// Keep the exact editing strings, including partial numeric input. No review,
// quote, validation result, account data or permission travels with the form.
export type TicketFields = {
  side: PaperDraft['side']
  kind: PaperDraft['type']
  qty: string
  limit: string
  stop: string
  trail: string
  trailUnit: NonNullable<PaperDraft['trailUnit']>
  offset: string
  exits: ExitFields[]
  rules: PaperDraft['rules']
  duration: NonNullable<PaperDraft['tif']>
}

// One slot for the current symbol in the main desk. Detached tickets and
// replacement dialogs own independent forms. Never write a draft to storage.
export function createTicketDraft(source: Source, symbol: string) {
  let draft: TicketFields | undefined
  return {
    read: (feed: Source, ticker: string) => (feed === source && ticker === symbol ? draft : undefined),
    update: (fields: TicketFields | undefined) => {
      draft = fields
    },
    clear: () => {
      draft = undefined
    },
  }
}
export type TicketDraft = ReturnType<typeof createTicketDraft>
