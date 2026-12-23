import type { MarketEvent } from '../../shared/research.ts'
import { shiftDate } from '../../shared/research.ts'

const text = (s: string) => s.replace(/\p{Cc}/gu, ' ').replace(/[\\;,]/g, (ch) => '\\' + ch)
const stamp = (date: Date) => date.toISOString().slice(0, 19).replace(/[:-]/g, '') + 'Z'
const dateStamp = (date: string) => date.replaceAll('-', '')
// Fold by encoded bytes so a multi-byte name can span multiple calendar lines.
function fold(input: string) {
  const encoder = new TextEncoder()
  let out = '',
    bytes = 0
  for (const char of input) {
    const size = encoder.encode(char).length
    if (bytes + size > 75) {
      out += '\r\n '
      bytes = 1
    }
    out += char
    bytes += size
  }
  return out
}
const easternHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
})
export function reminderChoices(item: MarketEvent, after: number) {
  const choices: { at: number; label: string }[] = []
  if (item.instant) {
    choices.push({ at: item.instant * 1000 - 15 * 60000, label: '15 minutes before' })
    choices.push({ at: item.instant * 1000 - 3600000, label: '1 hour before' })
  }
  for (const days of [1, 7]) {
    const day = shiftDate(item.day, -days)
    // Resolve 09:00 in New York on the reminder date, including DST changes.
    const at = [13, 14]
      .map((h) => Date.parse(day + 'T' + h + ':00Z'))
      .find((t) => easternHour.format(t) === '09')
    if (at) choices.push({ at, label: (days === 1 ? '1 day' : '1 week') + ' before · 9 AM ET' })
  }
  return choices.filter((c) => c.at > after)
}
export function eventFile(
  item: MarketEvent,
  source: 'aries' | 'demo',
  now: Date,
  id: string,
  reminder?: number,
) {
  if (reminder !== undefined && !reminderChoices(item, now.getTime()).some((c) => c.at === reminder))
    throw new Error('Choose an upcoming reminder for this event.')
  const subject = [source === 'demo' ? 'Orbit demo' : 'Orbit', item.symbol, item.title]
    .filter(Boolean)
    .join(' · ')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Orbit//Market calendar//EN',
    'BEGIN:VEVENT',
    'UID:' + id + '@orbit',
    'DTSTAMP:' + stamp(now),
    ...(item.instant
      ? ['DTSTART:' + stamp(new Date(item.instant * 1000))]
      : [
          'DTSTART;VALUE=DATE:' + dateStamp(item.day),
          'DTEND;VALUE=DATE:' + dateStamp(shiftDate(item.day, 1)),
        ]),
    'SUMMARY:' + text(subject),
    'DESCRIPTION:' +
      text(
        [item.publisher, item.when, item.detail, 'Dates and times may change.']
          .filter(Boolean)
          .join(' · '),
      ),
    'TRANSP:TRANSPARENT',
    ...(reminder
      ? [
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER;VALUE=DATE-TIME:' + stamp(new Date(reminder)),
          'DESCRIPTION:' + text(subject),
          'END:VALARM',
        ]
      : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}
export function downloadEvent(item: MarketEvent, source: 'aries' | 'demo', reminder?: number) {
  const file = eventFile(item, source, new Date(), crypto.randomUUID(), reminder)
  const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'orbit-' + (source === 'demo' ? 'demo-' : '') + item.day + '-' + item.category + '.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
