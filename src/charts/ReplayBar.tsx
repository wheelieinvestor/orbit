import { useEffect, useState, useRef, type Dispatch } from 'react'
import { Dialog } from '../components/Core.tsx'
import { Pause, Play, RotateCcw, StepBack, StepForward, X } from 'lucide-react'
import { speeds, type Replay, type ReplayAction } from './replay.ts'
import { formatTime, sessionStarts } from './studies.ts'

function ReplayRange({
  owner,
  replay,
  intraday,
  send,
  close,
}: {
  replay: Replay
  intraday: boolean
  send: Dispatch<ReplayAction>
  owner: Document
  close: () => void
}) {
  const [from, setFrom] = useState(String(replay.count))
  const [to, setTo] = useState(String(replay.loop?.to ?? replay.snapshot.length))
  const valid = (x: string) => /^[1-9]\d*$/.test(x) && Number(x) <= replay.snapshot.length
  const starts = intraday ? sessionStarts(replay.snapshot) : null
  const pick = (i: number) => formatTime(replay.snapshot[i - 1].time, intraday)
  return (
    <Dialog owner={owner} title="Jump or loop" close={close}>
      <div className="ct-range-editor">
        <p>
          Choose a bar by number{intraday ? ' or jump to the first loaded bar of a session' : ''}. A loop
          repeats its range until you turn it off.
        </p>
        {starts && (
          <label>
            Trading date
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) setFrom(e.target.value)
              }}
            >
              <option value="">Choose date…</option>
              {replay.snapshot.map((b, i) =>
                starts.has(b.time) ? (
                  <option key={b.time} value={i + 1}>
                    {pick(i + 1)}
                  </option>
                ) : null,
              )}
            </select>
          </label>
        )}
        {(
          [
            ['Start bar', from, setFrom],
            ['End bar', to, setTo],
          ] as const
        ).map(([name, value, set]) => (
          <div key={name}>
            <label>
              {name}
              <input
                aria-label={name}
                type="number"
                inputMode="numeric"
                min="1"
                max={replay.snapshot.length}
                value={value}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <small>
              {valid(value) ? pick(Number(value)) : 'Enter a bar from 1 to ' + replay.snapshot.length}
            </small>
          </div>
        ))}
        <footer>
          {replay.loop && (
            <button
              className="subtle"
              onClick={() => {
                send({ type: 'unloop' })
                close()
              }}
            >
              Stop looping
            </button>
          )}
          <button
            className="subtle"
            disabled={!valid(from)}
            onClick={() => {
              send({ type: 'unloop' })
              send({ type: 'seek', count: Number(from) })
              close()
            }}
          >
            Jump to start
          </button>
          <button
            className="action"
            disabled={!valid(from) || !valid(to) || Number(from) >= Number(to)}
            onClick={() => {
              send({ type: 'loop', from: Number(from), to: Number(to) })
              close()
            }}
          >
            Set loop
          </button>
        </footer>
      </div>
    </Dialog>
  )
}

export function ReplayBar({
  replay,
  intraday,
  send,
}: {
  replay: Replay
  intraday: boolean
  send: Dispatch<ReplayAction>
}) {
  const { count, running, speed, snapshot } = replay
  const [range, showRange] = useState<Document | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const first = replay.loop?.from ?? 1
  const end = replay.loop?.to ?? snapshot.length
  const last = count === end
  const stamp = formatTime(snapshot[count - 1].time, intraday)
  useEffect(() => {
    const owner = root.current?.ownerDocument,
      view = owner?.defaultView
    if (!running || !owner || !view) return
    const pauseIfHidden = () => {
      if (owner.hidden) send({ type: 'pause' })
    }
    const handle = view.setInterval(() => send({ type: 'tick', snapshot }), 1000 / speed)
    owner.addEventListener('visibilitychange', pauseIfHidden)
    pauseIfHidden()
    return () => {
      view.clearInterval(handle)
      owner.removeEventListener('visibilitychange', pauseIfHidden)
    }
  }, [running, speed, snapshot, send])

  const playLabel = running ? 'Pause replay' : last ? 'Play from start' : 'Play replay'
  return (
    <div ref={root} className="ct-replay" role="group" aria-label="Historical bar replay">
      {range && (
        <ReplayRange
          owner={range}
          replay={replay}
          intraday={intraday}
          send={send}
          close={() => showRange(null)}
        />
      )}
      <div className="ct-replay-head">
        <button
          className="ct-replay-jump"
          title="Jump to a bar or loop a range"
          aria-label="Jump or loop"
          onClick={(e) => {
            send({ type: 'pause' })
            showRange(e.currentTarget.ownerDocument)
          }}
        >
          {replay.loop ? 'Loop ' + first + '–' + end : 'Replay · Jump / loop'}
        </button>
        <span className="ct-replay-note">Historical bars only · No ticks · Orders unchanged</span>
        <time dateTime={new Date(snapshot[count - 1].time * 1000).toISOString()}>{stamp}</time>
        <button
          type="button"
          aria-label="Close replay"
          title="Close replay (Esc)"
          onClick={() => send({ type: 'close' })}
        >
          <X size={14} />
        </button>
      </div>
      <div className="ct-replay-controls">
        <button
          type="button"
          aria-label="Reset to first bar"
          title="Reset to first bar"
          onClick={() => send({ type: 'seek', count: first })}
        >
          <RotateCcw size={14} />
        </button>
        <button
          type="button"
          aria-label="Previous bar"
          title="Previous bar"
          disabled={count === first}
          onClick={() => send({ type: 'step', by: -1 })}
        >
          <StepBack size={14} />
        </button>
        <button
          type="button"
          className="ct-replay-play"
          aria-label={playLabel}
          title={playLabel}
          onClick={() => send({ type: 'toggle' })}
        >
          {running ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        </button>
        <button
          type="button"
          aria-label="Next bar"
          title="Next bar"
          disabled={last}
          onClick={() => send({ type: 'step', by: 1 })}
        >
          <StepForward size={14} />
        </button>
        <select
          aria-label="Replay speed"
          title="1× advances one bar per second"
          value={speed}
          onChange={(e) =>
            send({ type: 'speed', speed: Number(e.currentTarget.value) as Replay['speed'] })
          }
        >
          {speeds.map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
        <input
          type="range"
          min={first}
          max={end}
          step={1}
          value={count}
          aria-label="Replay position"
          aria-valuetext={'Bar ' + count + ' of ' + snapshot.length + ', ' + stamp}
          onPointerDown={() => running && send({ type: 'pause' })}
          onKeyDown={(e) => {
            if (running && /^(Arrow(Left|Right|Up|Down)|Page(Up|Down)|Home|End)$/.test(e.key)) {
              send({ type: 'pause' })
            }
          }}
          onChange={(e) => send({ type: 'seek', count: e.currentTarget.valueAsNumber })}
        />
        <span className="ct-replay-count">
          {count} / {end}
        </span>
      </div>
    </div>
  )
}
