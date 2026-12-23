import { parseTape, type Level, type Tape } from './replay.ts'

export type Print = { time: number; price: number; size: number; side: 'B' | 'A' | 'N' }
export type Snapshot = Tape & {
  format: 'depth.v1'
  provider: string
  mode: 'external' | 'example'
  stream: string
  sequence: number
  prints: Print[]
}

export const maxSnapshotBytes = 512000
export const freshnessMs = 15000
export const windowMs = 60000
export const printLimit = 100

export class SnapshotError extends Error {}
export function checkTime(time: number, now: number) {
  if (!Number.isSafeInteger(time) || !Number.isSafeInteger(now) || time > now + 1000)
    throw new SnapshotError('Invalid feed time. Check both clocks.')
  if (now - time > freshnessMs)
    throw new SnapshotError('Stale feed. Waiting for a book less than 15 seconds old.')
}

const identity = (s: Snapshot) =>
  JSON.stringify([s.mode, s.stream, s.provider, s.label, s.step, s.multiplier, s.ticks[0].venue])

// The stream contains independent depth samples and prints. Several executions
// may share the same millisecond and must never be collapsed into a single fill.
export function readSnapshot(text: string, now: number, prior?: Snapshot): Snapshot {
  if (!text || text.length > maxSnapshotBytes)
    throw new SnapshotError('Choose a nonempty depth file up to 512 KB.')
  let s: Snapshot
  try {
    s = parseTape(text) as Snapshot
  } catch {
    throw new SnapshotError('Invalid depth JSON. Check the book, tick size and timestamps.')
  }
  if (
    s.format !== 'depth.v1' ||
    !['external', 'example'].includes(s.mode) ||
    typeof s.provider !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,47}$/.test(s.provider) ||
    typeof s.stream !== 'string' ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(s.stream) ||
    !s.label.trim() ||
    !s.ticks[0].venue.trim() ||
    s.ticks.length > 128 ||
    !Number.isSafeInteger(s.sequence) ||
    s.sequence < 1 ||
    !Array.isArray(s.prints) ||
    s.prints.length > printLimit
  )
    throw new SnapshotError('Use a depth.v1 snapshot with a source, stream, sequence and prints.')
  const latest = s.ticks.at(-1)!.time
  checkTime(latest, now)
  if (
    s.ticks.some((t) => t.venue !== s.ticks[0].venue || t.trade !== null || latest - t.time > windowMs)
  )
    throw new SnapshotError('Use recent, single-venue depth and a separate prints array.')
  for (const [i, p] of s.prints.entries()) {
    if (
      !p ||
      !Number.isSafeInteger(p.time) ||
      p.time > latest ||
      latest - p.time > windowMs ||
      (i > 0 && p.time < s.prints[i - 1].time) ||
      !Number.isFinite(p.price) ||
      p.price <= 0 ||
      p.price > 1e8 ||
      Math.abs(p.price / s.step - Math.round(p.price / s.step)) >= 1e-6 ||
      !Number.isSafeInteger(p.size) ||
      p.size < 1 ||
      p.size > 1e8 ||
      !['A', 'B', 'N'].includes(p.side)
    )
      throw new SnapshotError('Invalid or unordered prints.')
  }
  if (prior) {
    if (identity(s) !== identity(prior))
      throw new SnapshotError('Feed identity changed. Disconnect before switching sources.')
    const last = prior.ticks.at(-1)!.time
    if (s.sequence < prior.sequence || latest < last)
      throw new SnapshotError('Sequence or time moved backwards. Check the publisher.')
    if (s.sequence === prior.sequence) {
      if (JSON.stringify(s) !== JSON.stringify(prior))
        throw new SnapshotError('Feed changed without a new sequence.')
      return prior
    }
    if (latest === last) throw new SnapshotError('New sequence requires a newer book.')
    const overlap = new Map(prior.ticks.map((t) => [t.time, t]))
    if (s.ticks.some((t) => t.time <= last && JSON.stringify(t) !== JSON.stringify(overlap.get(t.time))))
      throw new SnapshotError('Feed revised a prior depth sample.')
    const carried = s.prints.filter((p) => p.time <= last)
    if (
      carried.length &&
      JSON.stringify(carried) !== JSON.stringify(prior.prints.slice(-carried.length))
    )
      throw new SnapshotError('Feed revised prior prints.')
  }
  return s
}

export function volumes(s: Snapshot) {
  const book = s.ticks.at(-1)!
  const sum = (rows: Level[]) => rows.reduce((n, r) => n + r[1], 0)
  const bids = sum(book.bids),
    asks = sum(book.asks)
  let buy = 0,
    sell = 0,
    unknown = 0
  for (const p of s.prints) {
    if (p.side === 'B') buy += p.size
    else if (p.side === 'A') sell += p.size
    else unknown += p.size
  }
  return {
    bids,
    asks,
    imbalance: (100 * (bids - asks)) / (bids + asks),
    buy,
    sell,
    unknown,
    delta: buy - sell,
  }
}

export async function loadSnapshot(file: Pick<File, 'size' | 'text'>, prior?: Snapshot) {
  if (!file.size || file.size > maxSnapshotBytes)
    throw new SnapshotError('Choose a nonempty depth file up to 512 KB.')
  const text = await file.text()
  return readSnapshot(text, Date.now(), prior)
}
