import { describe, test, expect } from 'vitest'
import {
  commandId,
  destinations,
  readNavigation,
  searchTools,
  shortcutFor,
  keys,
} from '../src/desktop/destinations.ts'
const press = {
  code: 'Digit3',
  key: '£',
  altKey: true,
  ctrlKey: false,
  shiftKey: false,
  metaKey: false,
  isComposing: false,
  repeat: false,
}
describe('workstation commands', () => {
  test('supports physical Option keys and refuses repeat, modified, input method and disabled actions', () => {
    const basic = readNavigation(null)
    expect(shortcutFor(press, basic)?.label).toBe('Scan')
    expect(shortcutFor({ ...press, code: 'KeyL', shiftKey: true }, basic)?.label).toBe('Arrange panels')
    for (const m of [
      { repeat: true },
      { altKey: false },
      { metaKey: true },
      { ctrlKey: true },
      { isComposing: true },
    ])
      expect(shortcutFor({ ...press, ...m }, basic)).toBeUndefined()
    expect(shortcutFor(press, { ...basic, enabled: false })).toBeUndefined()
    expect(keys.some((k) => k.endsWith('B') || k.endsWith('S'))).toBe(false)
    expect(new Set(destinations.map(commandId)).size).toBe(destinations.length)
  })
  test('validates customization before restoring settings', () => {
    const prefs = readNavigation({
      compact: true,
      dock: ['Scan', 'Overview', 'Charts', 'Options'],
      panels: ['Movers', 'Markets'],
      bindings: { 'Scan/Option Hacker': '3' },
    })
    expect(shortcutFor(press, prefs)?.label).toBe('Option Hacker')
    expect(prefs.panels).toEqual(['Movers', 'Markets'])
    expect(
      readNavigation({
        ...prefs,
        dock: ['Scan', 'Scan', 'Monitor', 'Trade'],
        panels: ['Unknown'],
        bindings: { 'Go to/Scan': 'U', 'Go to/Trade': 'U' },
      }),
    ).toEqual({ ...readNavigation(null), compact: true })
    expect(readNavigation({ bindings: { 'Go to/Trade': 'B' } })).toEqual(readNavigation(null))
    expect(readNavigation({ bindings: {} }).bindings).toEqual({})
  })
  test('search uses all tokens and omits private destinations in demo', () => {
    expect(searchTools('hacker scan option', false).map((d) => d.label)).toEqual(['Option Hacker'])
    expect(searchTools('aries', false)).toEqual([])
    expect(searchTools('aries', true)).toEqual([])
  })
})
