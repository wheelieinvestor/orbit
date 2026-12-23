import { Bell, X } from 'lucide-react'
import type { DrawingAlerts } from './useDrawingAlerts.ts'

export function DrawingAlertStatus({ alerts }: { alerts: DrawingAlerts }) {
  const count = alerts.watches.length
  if (!count && !alerts.notice) return null
  const pending = alerts.watches.filter((w) => !w.last).length
  const summary =
    count +
    ' drawing alert' +
    (count === 1 ? '' : 's') +
    (pending ? ' · ' + pending + ' awaiting fresh trades' : ' · Monitoring')
  const text = alerts.notice || summary
  return (
    <div className="ct-line-status">
      <Bell size={13} />
      <span role="status" title={text}>
        {text}
      </span>
      {count > 0 && (
        <button type="button" aria-label="Stop all drawing alerts" onClick={() => alerts.cancel()}>
          Stop {count}
        </button>
      )}
      {alerts.notice && (
        <button type="button" aria-label="Dismiss drawing alert message" onClick={alerts.dismiss}>
          <X size={14} />
        </button>
      )}
    </div>
  )
}
