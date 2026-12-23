// Wire contract. Unix seconds, USD, actual shares/contracts, decimal IV (0.20 = 20%).
export type Source = 'demo' | 'aries' | 'public'
export const marketName = (source: Source) =>
  source === 'public' ? 'Public' : source === 'aries' ? 'Aries' : 'Demo'
export type Instrument = 'EQUITY' | 'INDEX'
export type Interval = '1m' | '5m' | '15m' | '1h' | '1d' | '1w'
export type Session = 'regular' | 'extended'
export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number | null
}
export interface Quote {
  closeDate?: string // Eastern trading date if the source is a completed daily bar, not a trade print
  symbol: string
  last: number | null
  bid: number | null
  ask: number | null
  bidSize: number | null
  askSize: number | null
  previousClose: number | null
  volume: number | null
  lastTime: number | null
  bidTime: number | null
  askTime: number | null
  high?: number | null
  low?: number | null
  open?: number | null
}
export interface OptionContract {
  symbol: string
  underlying: string
  expiration: string // YYYY-MM-DD
  type: 'call' | 'put'
  strike: number
  bid: number | null
  ask: number | null
  last: number | null
  volume: number | null
  openInterest: number | null
  iv: number | null
  delta: number | null
  gamma: number | null
  theta: number | null
  vega: number | null
  multiplier: number | null
  lastTime: number | null
  bidTime?: number | null
  askTime?: number | null
}
export interface Position {
  symbol: string
  type: string
  quantity: number
  averageCost: number | null
  marketValue: number | null
  last: number | null
  openPnl: number | null
  dayPnl: number | null
}
export interface Portfolio {
  equity: number | null
  buyingPower: number | null
  cash: number | null
  positions: Position[]
}
export interface MarketProvider {
  instruments?(): Promise<string[]>
  quotes(symbols: string[]): Promise<Quote[]>
  bars(symbol: string, interval: Interval, session: Session): Promise<Bar[]>
  expirations(symbol: string): Promise<string[]>
  chain(symbol: string, expiration: string): Promise<OptionContract[]>
  portfolio(): Promise<Portfolio>
}
export interface DataResponse<T> {
  source: Source
  at: number
  data: T
}
export interface Capabilities {
  tag?: string
  aries: boolean
  public?: boolean
  portfolio: boolean
  demoTime: number
}
