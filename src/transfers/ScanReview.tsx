import { Fragment } from 'react'
import { derivativeFields, fields, deferred } from '../desktop/derivativeScan.ts'
import { columns, type Row } from '../discovery/market.ts'
import { stockFields, type StockField } from '../discovery/stockMetrics.ts'
import type { ScanTransfer } from './scans.ts'

const range = (min: string, max: string) =>
  min && max ? min + ' to ' + max : min ? '≥ ' + min : max ? '≤ ' + max : 'Off'
type Line = [string, string]
function describe(s: ScanTransfer) {
  const rows: Line[] = [
    ['Search', s.tool],
    ['Name', s.name],
  ]
  if (s.tool === 'Stock Hacker') {
    const { query: q, sort } = s
    rows.push(['Scan in', q.scope || 'All covered symbols'])
    if (q.intersect) rows.push(['Intersect with', q.intersect])
    if (q.exclude) rows.push(['Exclude', q.exclude])
    if (q.search) rows.push(['Text', q.search])
    if (q.priceMin || q.priceMax) rows.push(['Price ($)', range(q.priceMin, q.priceMax)])
    if (q.pctMin || q.pctMax) rows.push(['Day change (%)', range(q.pctMin, q.pctMax)])
    if (q.volMin) rows.push(['Volume', '≥ ' + q.volMin])
    if (q.spreadMax) rows.push(['Spread (%)', '≤ ' + q.spreadMax])
    if (q.ratioDate) rows.push(['Financial date', q.ratioDate])
    for (const r of q.rules)
      rows.push([r.group + ' · ' + stockFields[r.field].label, range(r.min, r.max)])
    const sortName = columns[sort.key as keyof Row] ?? stockFields[sort.key as StockField].label
    rows.push(['Sort', sortName + (sort.asc ? ' ↑' : ' ↓')])
  } else {
    const { family, scope, custom, selection, date, minDte, maxDte, steps, body, filter, sort } = s.setup
    rows.push(
      ['Strategy', family],
      ['Scan in', scope === 'symbol' ? 'Selected symbol' : scope === 'custom' ? custom : scope.slice(5)],
    )
    rows.push([
      'Expirations',
      selection === 'date'
        ? date
        : (deferred(family) || family === 'All' ? '2' : selection) +
          ' within ' +
          minDte +
          '–' +
          maxDte +
          ' DTE',
    ])
    if (family !== 'Single') rows.push(['Strike steps', String(steps)], ['Body steps', String(body)])
    if (filter.text) rows.push(['Text', filter.text])
    if (filter.side !== 'all') rows.push(['Side', filter.side])
    if (filter.cash !== 'all') rows.push(['Cash', filter.cash])
    if (filter.money !== 'all') rows.push(['Moneyness', filter.money])
    for (const [key, value] of Object.entries(filter.limits))
      if (value) rows.push([fields[key as keyof typeof fields], value])
    for (const r of filter.rules ?? [])
      rows.push([r.group + ' · ' + derivativeFields[r.field].label, range(r.min, r.max)])
    rows.push(['Sort', sort.field + (sort.desc ? ' ↓' : ' ↑')])
  }
  return rows
}

export function ScanReview({ scan }: { scan: ScanTransfer }) {
  return (
    <>
      <p>
        Only settings travel with this file. Review any search text, list names and tickers. Results,
        balances, orders and alert subscriptions stay out of the file.
      </p>
      <dl>
        {describe(scan).map(([label, value], index) => (
          <Fragment key={index}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <p>
        Open Scan → {scan.tool} and load the saved search to use it. Importing leaves current filters
        unchanged, starts no alerts and requests no prices.
      </p>
    </>
  )
}
