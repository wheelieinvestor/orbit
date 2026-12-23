import type { Bar, DataResponse } from '../../shared/model.ts'

// The chart expects strictly increasing timestamps. Keep the most recent valid correction.
export function prepareBars(raw: readonly Bar[]): Bar[] {
  const unique = new Map<number, Bar>()
  for (const bar of raw) {
    if (!bar || !Number.isSafeInteger(bar.time) || bar.time < 0 || bar.time > 253402300799) continue
    if (![bar.open, bar.high, bar.low, bar.close].every((value) => Number.isFinite(value) && value >= 0))
      continue
    if (bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) continue
    const volume = bar.volume
    unique.set(
      bar.time,
      volume == null || !Number.isFinite(volume) || volume < 0 ? { ...bar, volume: null } : bar,
    )
  }
  return [...unique.values()].sort((a, b) => a.time - b.time)
}

// Normalize at the point where data enters the UI. Keep the raw cache intact
// for consumers such as pattern scans that apply their own strict gap checks.
export function chartResponse(response: DataResponse<Bar[]>): DataResponse<Bar[]> {
  const data = prepareBars(response.data)
  if (!data.length && response.data.length) throw Error('Chart data is unavailable. Try again.')
  return { ...response, data }
}
