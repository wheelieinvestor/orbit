import { describe, it, expect } from 'vitest'
import {
  buttonDraft,
  buttonSettings,
  commands,
  defaultButtons,
  quickOrder,
  readButtons,
} from '../src/ladder/quickButtons.ts'

describe('Active Trader paper button configuration', () => {
  it('round trips compact rows, skips empty slots and removes extra fields', () => {
    const draft = buttonDraft(defaultButtons())
    draft.sizes = ['17', '', '150', '', '120']
    draft.primary = ['', 'buyMarket', 'buyMark']
    draft.secondary = ['', '', '']
    const expected = { primary: ['buyMarket', 'buyMark'], secondary: [], sizes: [17, 150, 120] }
    expect(buttonSettings(draft)).toEqual(expected)
    expect(readButtons({ ...expected, symbol: 'NVDA', draft: 123 })).toEqual(expected)
  })
  it('rejects malformed actions, out-of-range quantities, duplicates and oversized arrays', () => {
    const initial = defaultButtons()
    for (const broken of [
      { primary: [] },
      { primary: ['__proto__'] },
      { primary: ['constructor'] },
      { primary: ['live'] },
      { secondary: ['close'] },
      { sizes: [] },
      { sizes: [0] },
      { sizes: [3, 3] },
      { sizes: ['5'] },
      { sizes: [1.2] },
      { sizes: [100_000_000] },
      { sizes: [1, 2, 3, 4, 5, 6] },
      { primary: ['buyBid', 'buyAsk', 'buyMark', 'sellBid'] },
    ])
      expect(readButtons({ ...initial, ...broken })).toEqual(initial)
    for (const s of ['1.1', '1e2', '000000000', '10', '1,000', '-1', '0', ' 4', '+10', '   ']) {
      const draft = buttonDraft(initial)
      draft.sizes[0] = s
      expect(typeof buttonSettings(draft)).toBe('string')
    }
  })
  it('selects the correct side, quantity and price for all actions', () => {
    for (const [key, label] of Object.entries(commands)) {
      const pick = quickOrder(key as keyof typeof commands, 12340, 12343, 7, 11)
      const side = label.startsWith('Buy') ? 'buy' : 'sell'
      const mode = label === 'Close' ? 'close' : label.endsWith('MKT') ? 'market' : 'limit'
      const level = label.endsWith('Mark')
        ? 12342
        : label.endsWith('Ask') || key === 'buyMarket'
          ? 12343
          : 12340
      expect(pick).toEqual({ level, mode, side, shares: label === 'Close' ? 11 : 7 })
    }
  })
  it('disables a bad market and never treats zero free shares as closable', () => {
    for (const action of Object.keys(commands) as (keyof typeof commands)[]) {
      expect(quickOrder(action, 20001, 20000, 5, 10)).toBeNull()
      expect(quickOrder(action, null, 20001, 5, 10)).toBeNull()
      expect(quickOrder(action, 20000, null, 5, 10)).toBeNull()
      expect(quickOrder(action, 20000, 20001, 0, 0)).toBeNull()
    }
    expect(quickOrder('close', 20000, 20001, 5, 0)).toBeNull()
    expect(quickOrder('close', 20000, 20001, 0, 11)?.shares).toBe(11)
  })
})
