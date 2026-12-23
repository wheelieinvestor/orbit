import { createContext, useContext } from 'react'
import type { Currency, Snapshot, Swap } from './model.ts'

export interface FxState {
  map?: Snapshot | null
  rates?: Swap[] | null
  watch: string[]
  quote: Currency
  picked: Currency
  day: string
  size: string
  scope: 'All pairs' | 'FX watchlist'
}
export type FxKey = 'map' | 'rates'
interface Session {
  state: FxState
  update: (patch: Partial<FxState>) => void
  claim: (kind: FxKey) => () => boolean
}
export const FxContext = createContext<Session | null>(null)
export function useFx() {
  const session = useContext(FxContext)
  if (!session) throw Error('FX workspace unavailable')
  return session
}
