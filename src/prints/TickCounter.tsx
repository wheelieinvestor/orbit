import { useEffect, useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { counterModes, printTiming, type CounterSettings, type tickCounter } from './counter.ts'

interface Controls {
  settings: CounterSettings
  change: (settings: CounterSettings) => void
}

function Mode({ settings, change, description }: Controls & { description?: string }) {
  return (
    <select
      aria-label={description ? 'Change tick counter display' : 'Tick counter'}
      aria-describedby={description}
      value={settings.mode}
      onChange={(e) => change({ ...settings, mode: e.target.value as CounterSettings['mode'] })}
    >
      {counterModes.map((mode) => (
        <option key={mode}>{mode}</option>
      ))}
    </select>
  )
}

export function CounterControls({ settings, change }: Controls) {
  return (
    <div className="pc-counter-controls">
      <label>
        Counter
        <Mode settings={settings} change={change} />
      </label>
      <select
        aria-label="Counter location"
        value={settings.location}
        disabled={settings.mode === 'Off'}
        onChange={(e) =>
          change({ ...settings, location: e.target.value as CounterSettings['location'] })
        }
      >
        <option>Top</option>
        <option>Bottom</option>
      </select>
    </div>
  )
}

const format = new Intl.NumberFormat('en-US')

export function TickCounter({
  count,
  replay,
  settings,
  change,
}: Controls & { count: NonNullable<ReturnType<typeof tickCounter>>; replay: boolean }) {
  const id = useId()
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (replay) return
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [replay])
  const warning = replay ? '' : printTiming(count.time, Math.max(clock, Date.now()))
  return (
    <label className="pc-counter" title="Latest tick bar · Choose a display mode">
      <span id={id} className="pc-counter-values">
        {replay && <span>Replay</span>}
        {warning && <span className="pc-vwap">{warning}</span>}
        <span>
          {count.up ? 'Latest' : 'Next'} #{format.format(count.id)}
        </span>
        {settings.mode !== 'Count down' && (
          <b>
            {format.format(count.up)} {count.up === 1 ? 'tick' : 'ticks'}
          </b>
        )}
        {settings.mode !== 'Count up' && <b>{format.format(count.down)} left</b>}
      </span>
      <ChevronDown size={13} aria-hidden="true" />
      <Mode settings={settings} change={change} description={id} />
    </label>
  )
}
