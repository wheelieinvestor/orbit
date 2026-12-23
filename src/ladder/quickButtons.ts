import { sizeOK } from '../broker/templates.ts'
import { linkedLevel, stageProblem } from './staging.ts'
import type { Side } from './levels.ts'

export const commands = {
  buyMarket: 'Buy MKT',
  sellMarket: 'Sell MKT',
  close: 'Close',
  buyBid: 'Buy Bid',
  buyAsk: 'Buy Ask',
  buyMark: 'Buy Mark',
  sellBid: 'Sell Bid',
  sellAsk: 'Sell Ask',
  sellMark: 'Sell Mark',
} as const
export type Command = keyof typeof commands
export type Buttons = { primary: Command[]; secondary: Command[]; sizes: number[] }
export type ButtonDraft = { primary: string[]; secondary: string[]; sizes: string[] }
export const defaultButtons = (): Buttons => ({
  primary: ['buyMarket', 'sellMarket', 'close'],
  secondary: ['buyBid', 'buyMark', 'sellAsk'],
  sizes: [1, 5, 10, 50, 100],
})

const isCommand = (key: unknown): key is Command =>
  typeof key === 'string' && Object.hasOwn(commands, key)
const unique = (values: unknown[]) => new Set(values).size === values.length
function check(primary: unknown[], secondary: unknown[], sizes: unknown[]): Buttons | string {
  if (
    !primary.length ||
    primary.length > 3 ||
    secondary.length > 3 ||
    !primary.every(isCommand) ||
    !secondary.every(isCommand)
  )
    return 'Choose at least one first-row action and up to three on each row.'
  if (!unique([...primary, ...secondary])) return 'Use each action only once across the two rows.'
  if (!sizes.length || sizes.length > 5 || !sizes.every(sizeOK))
    return 'Choose one to five whole share quantities from 1 to 99,999,999.'
  if (!unique(sizes)) return 'Use a different share quantity for each preset.'
  return { primary: [...primary], secondary: [...secondary], sizes: [...sizes] }
}
export function readButtons(raw: unknown): Buttons {
  const v = raw as Partial<Buttons> | null
  if (!v || !Array.isArray(v.primary) || !Array.isArray(v.secondary) || !Array.isArray(v.sizes))
    return defaultButtons()
  const result = check(v.primary, v.secondary, v.sizes)
  return typeof result === 'string' ? defaultButtons() : result
}
export function buttonDraft(buttons: Buttons): ButtonDraft {
  const pad = (a: string[], n: number) => Array.from({ length: n }, (_, i) => a[i] ?? '')
  return {
    primary: pad(buttons.primary, 3),
    secondary: pad(buttons.secondary, 3),
    sizes: pad(buttons.sizes.map(String), 5),
  }
}
export function buttonSettings(draft: ButtonDraft): Buttons | string {
  const sizes = draft.sizes.filter((s) => s !== '')
  if (sizes.some((q) => !/^\d{1,8}$/.test(q))) return 'Use whole shares only, up to eight digits.'
  return check(draft.primary.filter(Boolean), draft.secondary.filter(Boolean), sizes.map(Number))
}

// This is a paper draft shortcut. Resolve the current price on the click,
// then use the ladder's normal stage checks, including quote freshness.
export function quickOrder(
  command: Command,
  bid: number | null,
  ask: number | null,
  quantity: number,
  free: number,
) {
  if (!isCommand(command) || !bid || !ask) return null
  const side: Side = command.startsWith('buy') ? 'buy' : 'sell'
  const mode = command === 'close' ? 'close' : command.endsWith('Market') ? 'market' : 'limit'
  const price =
    mode === 'limit'
      ? linkedLevel(
          bid,
          ask,
          command.endsWith('Bid') ? 'bid' : command.endsWith('Ask') ? 'ask' : 'mark',
          '0',
        )
      : side === 'buy'
        ? ask
        : bid
  const shares = mode === 'close' ? free : quantity
  if (price === null || stageProblem(mode, side, price, bid, ask, shares)) return null
  return { side, mode, level: price, shares } as const
}
