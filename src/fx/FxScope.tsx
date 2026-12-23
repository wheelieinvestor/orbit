import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { FxContext, type FxKey, type FxState } from './session.ts'

// Lifetime is bounded by this desk and feed. Never store imported observations.
export function FxScope({ demo, children }: { demo: boolean; children: ReactNode }) {
  const [state, set] = useState<FxState>(() => ({
    map: demo ? undefined : null,
    rates: demo ? undefined : null,
    watch: ['EUR/USD', 'USD/JPY', 'GBP/USD', 'USD/CAD'],
    quote: 'USD',
    picked: 'EUR',
    day: '',
    size: '100000',
    scope: 'All pairs',
  }))
  const versions = useRef({ map: 0, rates: 0 })
  const claim = useCallback((kind: FxKey) => {
    const n = ++versions.current[kind]
    return () => versions.current[kind] === n
  }, [])
  const update = useCallback((patch: Partial<FxState>) => set((old) => ({ ...old, ...patch })), [])
  const value = useMemo(() => ({ state, update, claim }), [state, update, claim])
  return <FxContext.Provider value={value}>{children}</FxContext.Provider>
}
