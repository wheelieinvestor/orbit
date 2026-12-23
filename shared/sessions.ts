// NYSE regular session calendar for US equities, not an execution or halt indicator.
// https://www.nyse.com/markets/hours-calendars
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
const eastern = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function tradingDay(t: number) {
  return eastern.format(t * 1000)
}
// Official NYSE cash calendars, including the January 2025 national day of mourning.
// See docs/EQUITIES.md for the historical schedules. These dates describe sessions,
// never the live availability of a specific instrument.
export const equityHistoryDays = 1826
const closed = new Set(
  [
    '2021-01-01 2021-01-18 2021-02-15 2021-04-02 2021-05-31 2021-07-05 2021-09-06 2021-11-25 2021-12-24',
    '2022-01-17 2022-02-21 2022-04-15 2022-05-30 2022-06-20 2022-07-04 2022-09-05 2022-11-24 2022-12-26',
    '2023-01-02 2023-01-16 2023-02-20 2023-04-07 2023-05-29 2023-06-19 2023-07-04 2023-09-04 2023-11-23 2023-12-25',
    '2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25',
    '2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25',
    '2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25',
    '2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24',
    '2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25',
  ].flatMap((year) => year.split(' ')),
)
const early = new Set([
  '2021-11-26',
  '2022-11-25',
  '2023-07-03',
  '2023-11-24',
  '2024-07-03',
  '2024-11-29',
  '2024-12-24',
  '2025-07-03',
  '2025-11-28',
  '2025-12-24',
  '2026-11-27',
  '2026-12-24',
  '2027-11-26',
  '2028-07-03',
  '2028-11-24',
])
export function regularMinutes(key: string) {
  return !openDate(key) ? 0 : early.has(key) ? 210 : 390
}
export function sessionLabel(t: number) {
  const key = tradingDay(t)
  const weekday = new Date(key + 'T12:00Z').getUTCDay()
  const wall = clock.format(t * 1000)
  if (key < '2021-01-01' || key > '2028-12-31') return 'ET session'
  if (weekday === 0 || weekday === 6 || closed.has(key) || wall < '04:00' || wall >= '20:00')
    return 'Market closed'
  if (wall < '09:30') return 'Pre-market'
  if (wall < (early.has(key) ? '13:00' : '16:00')) return 'Regular hours'
  if (early.has(key) && wall >= '17:00') return 'Market closed'
  return 'After hours'
}

export function openDate(key: string) {
  const dow = new Date(key + 'T12:00Z').getUTCDay()
  return dow > 0 && dow < 6 && !closed.has(key)
}
export function completedSession(t: number) {
  const today = tradingDay(t)
  const localTime = clock.format(t * 1000)
  const noon = Date.parse(today + 'T12:00Z')
  for (let i = 0; i <= 10; i++) {
    const d = new Date(noon - i * 86400000).toISOString().slice(0, 10)
    if (!openDate(d)) continue
    if (!i && localTime < (early.has(d) ? '13:00' : '16:00')) continue
    return d
  }
  throw new Error('Market calendar unavailable')
}
