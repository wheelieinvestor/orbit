import { useEffect, useRef, useState } from 'react'
import { signed, time, tone } from '../lib/format.ts'
import { checkTime, loadSnapshot, SnapshotError, volumes, type Snapshot } from './follow.ts'

type Reader = { handle: FileSystemFileHandle } | { file: File }
type Picker = (options: {
  multiple: false
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle[]>
const timestamp = (t: number) => time(t / 1000) + '.' + String(t % 1000).padStart(3, '0')
const px = (n: number) => Number(n.toFixed(8)).toString()
const message = (e: unknown) =>
  e instanceof SnapshotError
    ? e.message
    : 'Cannot read this file. Check the publisher and file permission.'

function Book({ snapshot: s, age }: { snapshot: Snapshot; age: number }) {
  const book = s.ticks.at(-1)!
  const v = volumes(s)
  const max = Math.max(...[...book.bids, ...book.asks].map((l) => l[1]))
  const shade = (n: number, side: 'up' | 'down') =>
    n
      ? 'linear-gradient(to ' +
        (side === 'up' ? 'left' : 'right') +
        ', color-mix(in srgb,var(--' +
        side +
        ') 22%, transparent) ' +
        (100 * n) / max +
        '%, transparent 0)'
      : undefined
  return (
    <>
      <div className="tw-actions">
        <b>{s.label}</b>
        <span className="tw-badge">
          {s.mode === 'example' ? 'SYNTHETIC EXAMPLE' : 'External file · unverified'} · {s.provider} ·{' '}
          {book.venue}
        </span>
        <span>
          {timestamp(book.time)} ET · {(age / 1000).toFixed(1)}s old · #{s.sequence}
        </span>
      </div>
      <div className="tw-stats">
        <div>
          <small>Bid depth</small>
          <span className="positive">{v.bids}</span>
        </div>
        <div>
          <small>Ask depth</small>
          <span className="negative">{v.asks}</span>
        </div>
        <div>
          <small>Book imbalance</small>
          <span className={tone(v.imbalance)}>{signed(v.imbalance, '%')}</span>
        </div>
        <div>
          <small>Buy volume</small>
          {v.buy}
        </div>
        <div>
          <small>Sell volume</small>
          {v.sell}
        </div>
        <div>
          <small>Print delta</small>
          <span className={tone(v.delta)}>{v.delta}</span>
        </div>
      </div>
      <div className="tw-body">
        <section className="tw-panel">
          <h3>
            Local depth <small>Spread {px(book.asks[0][0] - book.bids[0][0])}</small>
          </h3>
          <div className="tw-scroll" style={{ maxHeight: 300 }}>
            <table className="tw-table" aria-label="Local book">
              <thead>
                <tr>
                  <th>Size</th>
                  <th>Bid</th>
                  <th>Ask</th>
                  <th>Size</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.max(book.bids.length, book.asks.length) }, (_, i) => {
                  const b = book.bids[i],
                    a = book.asks[i]
                  return (
                    <tr key={i}>
                      <td style={{ background: shade(b?.[1], 'up') }}>{b?.[1]}</td>
                      <td className="positive">{b && px(b[0])}</td>
                      <td className="negative">{a && px(a[0])}</td>
                      <td style={{ background: shade(a?.[1], 'down') }}>{a?.[1]}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section className="tw-panel">
          <h3>
            Local time &amp; sales{' '}
            <small>
              {s.prints.length} prints · {v.unknown} units unclassified
            </small>
          </h3>
          <div className="tw-scroll" style={{ maxHeight: 300 }}>
            <table className="tw-table" aria-label="Local prints">
              <thead>
                <tr>
                  <th>ET</th>
                  <th>Price</th>
                  <th>Size</th>
                  <th>Aggressor</th>
                </tr>
              </thead>
              <tbody>
                {s.prints
                  .slice()
                  .reverse()
                  .map((p, i) => (
                    <tr key={i}>
                      <td>{timestamp(p.time)}</td>
                      <td>{px(p.price)}</td>
                      <td>{p.size}</td>
                      <td className={p.side === 'B' ? 'positive' : p.side === 'A' ? 'negative' : ''}>
                        {p.side === 'B' ? 'Buy' : p.side === 'A' ? 'Sell' : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!s.prints.length && <p className="tw-note">No prints in this window.</p>}
          </div>
        </section>
      </div>
      <p className="tw-note">
        Imbalance uses all displayed depth. Delta uses classified buys minus sells, up to 100 prints over
        the last minute. Snapshots can skip events.
      </p>
    </>
  )
}

export function FollowTape() {
  const picker = (globalThis as typeof globalThis & { showOpenFilePicker?: Picker }).showOpenFilePicker
  const [reader, select] = useState<Reader | null>(null)
  const prior = useRef<Snapshot | undefined>(undefined)
  const [view, display] = useState<{ snapshot: Snapshot; age: number } | null>(null)
  const [notice, report] = useState('')
  const manual = useRef<HTMLInputElement>(null)
  const following = reader && 'handle' in reader
  function change(next: Reader | null) {
    if (!next) prior.current = undefined
    display(null)
    report(next ? 'Reading snapshot…' : '')
    select(next)
  }
  async function follow() {
    if (!picker) return
    try {
      const [handle] = await picker.call(window, {
        multiple: false,
        types: [{ description: 'Rolling depth JSON', accept: { 'application/json': ['.json'] } }],
      })
      if (handle) change({ handle })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        report('File access unavailable. Try Read once.')
    }
  }
  useEffect(() => {
    if (!reader) return
    const source = reader
    let generation = 0
    let busy = false
    let current: Snapshot | undefined
    let readOnce = false
    function clear(label: string) {
      current = undefined
      display(null)
      report(label)
    }
    function refresh() {
      if (document.hidden) return
      if (current) {
        const stamp = current.ticks.at(-1)!.time
        const now = Date.now()
        try {
          checkTime(stamp, now)
          display({ snapshot: current, age: Math.max(0, now - stamp) })
        } catch (e) {
          clear(following ? message(e) : 'Snapshot expired. Choose Refresh file to read a fresh copy.')
        }
      }
      if (busy || readOnce) return
      busy = true
      const id = generation
      const active = () => id === generation && !document.hidden
      async function read(r: Reader) {
        try {
          const file = 'handle' in r ? await r.handle.getFile() : r.file
          if (!active()) return
          const snapshot = await loadSnapshot(file, prior.current)
          if (!active()) return
          prior.current = snapshot
          current = snapshot
          display({ snapshot, age: Math.max(0, Date.now() - snapshot.ticks.at(-1)!.time) })
          report('')
        } catch (e) {
          if (active()) clear(message(e))
        } finally {
          if (id === generation) {
            busy = false
            readOnce = 'file' in r
          }
        }
      }
      void read(source)
    }
    function visibility() {
      generation++
      busy = false
      if (document.hidden) {
        display(null)
        if (!readOnce) clear('Paused while this tab is hidden.')
      } else refresh()
    }
    document.addEventListener('visibilitychange', visibility)
    const timer = window.setInterval(refresh, 500)
    refresh()
    return () => {
      generation++
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [reader, following])
  return (
    <section className="tw-panel" aria-label="Local depth and prints">
      <div className="tw-actions">
        <b>Live depth file</b>
        {!reader && picker && (
          <button className="tw-primary" onClick={follow}>
            Follow JSON
          </button>
        )}
        {!following && (
          <button onClick={() => manual.current?.click()}>
            {reader ? 'Refresh file' : 'Read once'}
          </button>
        )}
        <input
          ref={manual}
          hidden
          type="file"
          accept=".json,application/json"
          aria-label="Read local depth snapshot"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) change({ file })
          }}
        />
        {reader && <button onClick={() => change(null)}>Disconnect file</button>}
        <span className="tw-badge">
          {reader ? (following ? 'Following · ' : 'One snapshot · ') : ''}View only · Separate from
          replay
        </span>
      </div>
      {!reader && (
        <p className="tw-note">
          {picker
            ? 'Follow a rolling depth.v1 JSON file or read a single snapshot.'
            : 'Automatic updates are unavailable here. Choose a fresh depth.v1 JSON snapshot.'}{' '}
          Your provider writes the file locally. It stays on this device. Never select a credentials
          file.
        </p>
      )}
      {notice && (
        <p className="tw-note" role="status">
          {notice}
        </p>
      )}
      {view && <Book snapshot={view.snapshot} age={view.age} />}
    </section>
  )
}
