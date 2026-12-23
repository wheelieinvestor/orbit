export const snippets = new Map([
  ['Last close', 'AddLabel(yes, "Last " + AsDollars(close), Color.CYAN);'],
  [
    'Trend cloud',
    'AddCloud(ExpAverage(close, 8), ExpAverage(close, 21), Color.UPTICK, Color.DOWNTICK);',
  ],
  [
    'Breakout bubble',
    'AddChartBubble(close > Highest(high, 20)[1], high, "Breakout", Color.LIGHT_GREEN);',
  ],
  ['Month divider', 'AddVerticalLine(GetMonth() != GetMonth()[1], "Month", Color.GRAY, Curve.POINTS);'],
  ['Candle colors', 'AssignPriceColor(if close > open then Color.LIGHT_GREEN else Color.LIGHT_RED);'],
  ['Close area', 'SetChartType(ChartType.AREA);'],
])

export interface ScriptEdit {
  code: string
  start: number
  end: number
}

// A selection ending at the start of the next line does not include it.
// Preserve indentation and blank lines so two toggles restore existing code.
export function commentLines(code: string, start: number, end: number): ScriptEdit {
  const first = start ? code.lastIndexOf('\n', start - 1) + 1 : 0
  const through = end > start && code[end - 1] === '\n' ? end - 1 : end
  const j = code.indexOf('\n', through)
  const last = j === -1 ? code.length : j
  const rows = code.slice(first, last).split('\n')
  const commented = rows.every((row) => !row.trim() || /^\s*#/.test(row))
  const newRows = rows
    .map((row) => {
      if (!row.trim()) return row
      return commented ? row.replace(/^(\s*)# ?/, '$1') : row.replace(/^(\s*)/, '$1# ')
    })
    .join('\n')
  return {
    code: code.slice(0, first) + newRows + code.slice(last),
    start: first,
    end: first + newRows.length,
  }
}
export function appendCommand(code: string, command: string): ScriptEdit {
  const prefix = code && !code.endsWith('\n') ? code + '\n' : code
  return { code: prefix + command, start: prefix.length, end: prefix.length + command.length }
}
