import { useState } from 'react'
import { Download } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { money, unitPrice, tone } from '../lib/format.ts'
import { reportCsv, type TradeReport } from './tradeReport.ts'
import './strategyReport.css'

export function StrategyReport({ data, close }: { data: TradeReport; close: () => void }) {
  const [failed, fail] = useState(false)
  const [filter, choose] = useState('All')
  const [reverse, sort] = useState(false)
  function exportReport() {
    fail(false)
    try {
      const url = URL.createObjectURL(new Blob([reportCsv(data)], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a')
      try {
        a.href = url
        a.download = 'orbit-' + data.symbol + '-' + data.interval + '-simulation.csv'
        document.body.append(a)
        a.click()
      } finally {
        a.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
    } catch {
      fail(true)
    }
  }
  const stamp = (t: number) => formatTime(t, isIntraday(data.interval))
  const rows = data.fills.filter(
    (f) => filter === 'All' || (filter === 'Exits' ? f.net !== null : f.net === null),
  )
  const metrics = [
    ['Closed P/L', money(data.realized)],
    ['Open P/L', money(data.open)],
    ['Best closed', money(data.best)],
    ['Worst closed', money(data.worst)],
    ['Avg closed', money(data.average)],
    ['Profit factor', data.profitFactor?.toFixed(2) ?? '—'],
    ['Fees', money(data.cost)],
    ['Time in trade', data.exposure.toFixed(1) + '%'],
  ]
  return (
    <Dialog title="Strategy report" close={close} wide>
      <section className="sl-statement" aria-label="Strategy report snapshot">
        <header>
          <b>
            {data.symbol} · {data.interval} ·{' '}
            {data.origin === 'CSV'
              ? 'Local CSV'
              : data.origin === 'aries'
                ? 'Aries data'
                : data.origin === 'public'
                  ? 'Public data'
                  : 'Demo'}
          </b>
          <span>
            {stamp(data.from)} – {stamp(data.to)}
          </span>
          <strong>Simulation only</strong>
        </header>
        <dl>
          {metrics.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="sl-report-controls">
          <span>
            {data.fills.length} {data.fills.length === 1 ? 'fill' : 'fills'} · {data.closed} closed{' '}
            {data.closed === 1 ? 'trade' : 'trades'} · {data.skipped} skipped
          </span>
          <select aria-label="Report rows" value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="All">All fills</option>
            <option>Entries</option>
            <option>Exits</option>
          </select>
          <button onClick={() => sort(!reverse)}>{reverse ? 'Newest first' : 'Oldest first'}</button>
          <button disabled={!data.fills.length} onClick={exportReport}>
            <Download size={14} />
            Export all fills
          </button>
        </div>
        {failed && <p role="alert">Cannot prepare the file. Check browser download settings.</p>}
        <div
          className="sl-report-table"
          tabIndex={0}
          role="region"
          aria-label="Simulated transaction detail"
        >
          <table aria-label="Strategy executions">
            <thead>
              <tr>
                {[
                  'Trade',
                  'Bar',
                  'Side',
                  'Shares',
                  'Price',
                  'Net cash flow',
                  'Trade P/L',
                  'Closed P/L',
                  'Position',
                ].map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(reverse ? rows.reverse() : rows).map((f) => (
                <tr key={f.id + f.leg}>
                  <td>{f.id}</td>
                  <td>{stamp(f.time)}</td>
                  <td>{f.leg}</td>
                  <td>{f.shares}</td>
                  <td>{unitPrice(f.price)}</td>
                  <td>{money(f.cash)}</td>
                  <td className={tone(f.net)}>{money(f.net)}</td>
                  <td className={tone(f.realized)}>{money(f.realized)}</td>
                  <td>{f.position}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p>No matching fills through this bar.</p>}
        </div>
        <footer>
          <p>
            {money(data.settings.capital)} capital · {data.settings.allocation}% allocation ·{' '}
            {money(data.settings.fee)} per fill · {data.settings.slip} bp slippage
          </p>
          {data.pending && <p>Pending signal · {data.pending} at the next available open.</p>}
          <p>
            Closed P/L includes both fees. Open P/L uses the latest close of {unitPrice(data.lastClose)}{' '}
            and one entry fee. Time in trade counts bars held at the close. Profit factor needs at least
            one closed loss.
          </p>
        </footer>
      </section>
    </Dialog>
  )
}
