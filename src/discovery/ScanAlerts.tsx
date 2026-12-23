import { useEffect, useState, useRef } from 'react'
import { Bell, ChevronDown, ChevronRight } from 'lucide-react'
import { timestamp, now } from '../lib/format.ts'
import { changeModes, usesRatios, type AlertMode, type DiscoveryProps, type Saved } from './market.ts'
import { scanChanges, type Baselines, type ScanChange } from './scanChanges.ts'

function summarize({ name, at, added, removed }: ScanChange) {
  return [
    name,
    timestamp(at),
    added.length ? 'Added ' + added.join(', ') : '',
    removed.length ? 'Removed ' + removed.join(', ') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function ScanAlerts({
  feed,
  saved,
  change,
  apply,
}: {
  feed: DiscoveryProps
  saved: Saved[]
  change: (name: string, mode: AlertMode) => void
  apply: (saved: Saved) => void
}) {
  const [log, record] = useState<ScanChange[]>([])
  const [open, show] = useState(false)
  const tracker = useRef<Baselines>(new Map())
  const enabled = saved.filter(
    (s) => !s.study && !usesRatios(s.query) && s.alert && s.alert !== 'Off',
  ).length
  const { asOf, closeDate, lists, quotes, source, error, loading, universe } = feed
  const paused =
    !asOf || loading || !!error || !!closeDate || (source !== 'demo' && Math.abs(now() - asOf) > 90)
  useEffect(() => {
    const clear = () => tracker.current.clear()
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [])
  useEffect(() => {
    if (document.hidden || paused || !enabled) {
      tracker.current.clear()
      return
    }
    const { next, events } = scanChanges(tracker.current, saved, { universe, lists, quotes, asOf })
    tracker.current = next
    if (events.length) record((old) => [...events, ...old].slice(0, 40))
  }, [asOf, paused, enabled, saved, quotes, universe, lists])
  if (!saved.length) return null
  return (
    <div className="sc-alerts">
      <div>
        <button type="button" aria-label="Scan alerts" aria-expanded={open} onClick={() => show(!open)}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Bell size={13} />
          Scan alerts{enabled ? ' · ' + enabled : ''}
        </button>
        <span role="status">
          {log.length
            ? summarize(log[0])
            : enabled
              ? paused
                ? 'Paused · Waiting for current quotes'
                : source === 'demo'
                  ? 'Frozen demo · No price updates'
                  : 'Watching fresh quotes while Stock Hacker is open'
              : saved.every((s) => s.study)
                ? 'Manual studies require Run study'
                : 'Watch additions and removals for saved scans'}
        </span>
      </div>
      {open && (
        <section aria-label="Saved scan alerts">
          <p>
            Updates use the visible Stock Hacker feed. Older quotes, session closes and missing data
            pause comparisons. No alerts are sent off this page.
          </p>
          <div className="sc-alert-rows">
            {saved.map((item) => (
              <div key={item.name}>
                <button onClick={() => apply(item)} title={'Load ' + item.name}>
                  {item.name}
                </button>
                {item.study ? (
                  <span>Manual study · no alerts</span>
                ) : usesRatios(item.query) ? (
                  <span>Dated ratios · load manually</span>
                ) : (
                  <select
                    aria-label={'Alert on ' + item.name}
                    value={item.alert ?? 'Off'}
                    onChange={(e) => change(item.name, e.target.value as AlertMode)}
                  >
                    {changeModes.map((mode) => (
                      <option key={mode} value={mode}>
                        {mode === 'Both' ? 'Added or removed' : mode}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </div>
          {!!log.length && (
            <>
              <button onClick={() => record([])}>Clear history</button>
              <ol>
                {log.map((event, i) => (
                  <li key={i}>{summarize(event)}</li>
                ))}
              </ol>
            </>
          )}
        </section>
      )}
    </div>
  )
}
