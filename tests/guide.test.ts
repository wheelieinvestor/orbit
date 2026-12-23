import { describe, expect, it } from 'vitest'
import { guideEntries } from '../src/guide/entries.ts'
import { accessFor, areas, matchesFor, section } from '../src/guide/guide.ts'
import { commandId, destinations, searchTools } from '../src/desktop/destinations.ts'
describe('workstation guide routing', () => {
  it('points each supported workflow to a desk command and each reference to a Schwab source', () => {
    const commands = new Set(destinations.map(commandId))
    const ids = new Set()
    for (const item of guideEntries) {
      expect(ids.has(item.id)).toBe(false)
      ids.add(item.id)
      expect(areas.slice(1)).toContain(section(item))
      const url = new URL(item.url)
      expect(['https://toslc.thinkorswim.com', 'https://www.schwab.com']).toContain(url.origin)
      expect(url.username + url.password + url.search).toBe('')
      if (item.target) expect(commands.has(commandId(item.target)), item.title).toBe(true)
      else expect(accessFor(item, true, true)).toBe('Unavailable')
    }
  })
  it('sends account help to paper positions and keeps live trading unavailable', () => {
    const entry = (query: string) => matchesFor(query, 'All sections')[0]
    expect(accessFor(entry('Account Features'), false, false)).toBe('Open')
    expect(accessFor(entry('Account Features'), true, false)).toBe('Open')
    expect(accessFor(entry('Account Features'), true, true)).toBe('Open')
    expect(accessFor(entry('Live trading'), true, true)).toBe('Unavailable')
    expect(accessFor(entry('Live trading'), true, false)).toBe('Unavailable')
    expect(accessFor(entry('Live trading'), false, false)).toBe('Unavailable')
    expect(accessFor(entry('Walk Limit'), false, false)).toBe('Open')
    expect(accessFor(entry('Trader TV'), true, true)).toBe('Unavailable')
  })
  it('includes a direct route for every command other than opening the guide itself', () => {
    const routes = new Set(guideEntries.flatMap((item) => (item.target ? [commandId(item.target)] : [])))
    expect(destinations.map(commandId).filter((id) => !routes.has(id))).toEqual([
      'Workspace/Workstation guide',
    ])
    expect(matchesFor('IV & skew', 'All sections')[0].target).toEqual({
      group: 'Analyze',
      label: 'IV & skew',
    })
    expect(matchesFor('Product Depth', 'All sections')[0].target).toEqual({
      group: 'Analyze',
      label: 'Product Depth',
    })
  })
  it('accepts familiar names, aliases and punctuation while preserving section filters', () => {
    expect(searchTools('thinkorswim', false)[0].label).toBe('Workstation guide')
    for (const [query, destination] of [
      ['Ondemand', 'Market replay'],
      ['RTD', 'Quotes'],
      ['thinkscript® editor', 'Strategy Lab'],
      ['level 2', 'Watchlist'],
      ['TICK CHARTS', 'Print charts'],
      ['IV & skew', 'Options'],
    ]) {
      const rows = matchesFor(query, 'All sections')
      if (query === 'IV & skew')
        expect(rows.some((item) => item.target?.label === 'IV & skew')).toBe(true)
      else expect(rows[0]?.target?.label, query).toBe(destination)
    }
    expect(matchesFor('Chart Describer', 'Left sidebar')[0].target?.label).toBe('Watchlist')
    expect(matchesFor('Chart Describer', 'Charts')[0].target?.label).toBe('Charts')
    expect(matchesFor('no-such-workflow-ever', 'Charts')).toHaveLength(0)
  })
})
