import { emptyTape } from '../../shared/stream.ts'
import type { PrintCapture } from '../prints/bars.ts'
import type { QuoteMatches } from './tapeEvents.ts'
export const statusLabels = {
  connecting: 'Connecting…',
  ready: 'Connected',
  hidden: 'Paused while the tab is hidden',
  stopped: 'Stream stopped',
  offline: 'Connection lost',
  overrun: 'Update limit exceeded',
  invalid: 'Update could not be verified',
  renewal: 'Stream authorization due for renewal',
  unavailable: 'Stream unavailable',
  expired: 'Session ended. Sign in again.',
  restricted: 'Market stream permission required',
  rate: 'Rate limit reached. Try again later.',
}
type Status = keyof typeof statusLabels
type Capture = Pick<PrintCapture, 'receive' | 'clear'>

// Replay uses local samples. Local market connections provide snapshots, without a tape stream.
export function useStream(_symbol: string | null, _capture?: Capture, _manual = false) {
  const locations: QuoteMatches['locations'] = new WeakMap()
  const status = 'unavailable' as Status
  return { status, tape: emptyTape(), locations, readers: 0, stop: () => {}, resume: () => {} }
}
