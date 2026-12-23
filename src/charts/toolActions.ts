export const toolActions = {
  fit: 'Fit',
  recent: 'Recent',
  zoomIn: 'Zoom +',
  zoomOut: 'Zoom −',
  candles: 'Candles',
  candleTrend: 'Candle Trend',
  heikin: 'Heikin Ashi',
  line: 'Line',
  percent: 'Percent',
  log: 'Log',
  ema: 'EMA',
  sma: 'SMA',
  volume: 'Volume',
  profile: 'Profile',
  vwap: 'VWAP',
  macd: 'MACD',
  price: 'Level',
  trend: 'Trend',
  horizontal: 'Ray',
  fib: 'Fibonacci',
  ruler: 'Measure',
  zone: 'Rectangle',
  up: 'Up arrow',
  down: 'Down arrow',
  arrow: 'Arrow line',
  ellipse: 'Ellipse',
  ray: 'Trend ray',
  vertical: 'Vertical',
  extension: 'Extension',
  timeRatios: 'Fib time ratios',
  timeExtension: 'Fib time extensions',
  cycles: 'Cycle brackets',
  pitchfork: 'Pitchfork',
  channel: 'Channel',
  regression: 'Regression',
  regressionLine: 'Regression line',
  quadrant: 'Quadrant lines',
  fibArcs: 'Fib arcs',
  fibFans: 'Fib fans',
  fibSpiral: 'Fib spiral',
  timeSeries: 'Fib time series',
  gannFans: 'Gann fans',
  avwap: 'Anchored VWAP',
} as const
export type QuickTool = keyof typeof toolActions
export const toolList = Object.keys(toolActions) as QuickTool[]
export const maxTools = 12
export const initialTools: QuickTool[] = [
  'fit',
  'recent',
  'percent',
  'ema',
  'vwap',
  'price',
  'trend',
  'ruler',
]
export function readTools(value: unknown) {
  if (!Array.isArray(value)) return
  const tools: QuickTool[] = []
  for (const item of value.slice(0, toolList.length)) {
    if (toolList.includes(item) && !tools.includes(item)) tools.push(item)
    if (tools.length === maxTools) break
  }
  return tools.length ? tools : undefined
}
