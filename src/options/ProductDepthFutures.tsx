import { useMemo, useState } from 'react'
import { Eye, EyeOff, Trash2 } from 'lucide-react'
import { now, tradingDay } from '../lib/format.ts'
import { ProductDepthPlot, depthColors, depthNumber } from './ProductDepthPlot.tsx'
import {
  curveId,
  futuresData,
  futuresHeader,
  maxImportChars,
  parseFutures,
  type FutureCurve,
} from './depthFutures.ts'

function CurveRow({
  curve,
  today,
  change,
  remove,
}: {
  curve: FutureCurve
  today: string
  change: (patch: Partial<FutureCurve>) => void
  remove: () => void
}) {
  const label = curveId(curve)
  const count = curve.contracts.length - curve.excluded.length
  const canMark = curve.date === today && curve.contracts.some((c) => c.mark !== null)
  return (
    <div className="pd-series">
      <div className="pd-row">
        <input
          type="color"
          value={curve.color}
          aria-label={'Color ' + label}
          onChange={(e) => change({ color: e.target.value })}
        />
        <strong style={{ color: curve.color }}>{label}</strong>
        <button
          aria-label={(curve.hidden ? 'Show ' : 'Hide ') + label}
          onClick={() => change({ hidden: !curve.hidden })}
        >
          {curve.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
        <button aria-label={'Remove ' + label} onClick={remove}>
          <Trash2 size={14} />
        </button>
      </div>
      <div className="pd-row">
        <select
          value={curve.price}
          disabled={!canMark}
          aria-label={'Price ' + label}
          onChange={(e) => change({ price: e.target.value === 'mark' ? 'mark' : 'last' })}
        >
          <option value="last">Last</option>
          {canMark && <option value="mark">Mark</option>}
        </select>
        <span>{curve.hidden ? 'Hidden' : count + ' months'}</span>
        {!canMark && <span>Last only</span>}
      </div>
      <details className="pd-months">
        <summary>Contract months</summary>
        <div>
          {curve.contracts.map((p) => {
            const active = !curve.excluded.includes(p.month)
            return (
              <label key={p.month}>
                <input
                  type="checkbox"
                  checked={active}
                  disabled={active && count === 1}
                  aria-label={label + ' ' + p.month}
                  onChange={() =>
                    change({
                      excluded: active
                        ? [...curve.excluded, p.month]
                        : curve.excluded.filter((m) => m !== p.month),
                    })
                  }
                />
                {p.month}
              </label>
            )
          })}
        </div>
      </details>
    </div>
  )
}

export function ProductDepthFutures() {
  const [text, edit] = useState('')
  const [curves, set] = useState<FutureCurve[]>([])
  const [error, fail] = useState('')
  const [open, show] = useState(true)
  const [relative, percent] = useState(false)
  const [ordinal, lock] = useState(false)
  const [delta, differences] = useState(false)
  const [key, choose] = useState<number | null>(null)
  const today = tradingDay(now())
  const eligible = useMemo(
    () =>
      curves.map((c) => (c.date === today || c.price === 'last' ? c : { ...c, price: 'last' as const })),
    [curves, today],
  )
  const data = useMemo(() => futuresData(eligible, relative, ordinal), [eligible, relative, ordinal])
  const index = key !== null && data.axis.includes(key) ? data.axis.indexOf(key) : 0
  function apply() {
    try {
      const imported = parseFutures(text, tradingDay(now()))
      set(
        imported.map((c, i) => ({
          ...c,
          color: depthColors[i],
          price: 'last',
          hidden: false,
          excluded: [],
        })),
      )
      edit('')
      fail('')
      show(false)
      choose(null)
    } catch (e) {
      fail(
        (e instanceof Error ? e.message : 'Invalid CSV.') +
          (curves.length ? ' Existing curves unchanged.' : ''),
      )
    }
  }
  function inspect(i: number) {
    choose(data.axis[i])
  }
  return (
    <>
      <div className="pd-toolbar">
        <strong>Futures curves</strong>
        <span>Local snapshots only · No feed or stored history</span>
        {!!curves.length && (
          <button aria-expanded={open} onClick={() => show(!open)}>
            {open ? 'Close import' : 'Import CSV'}
          </button>
        )}
      </div>
      {(open || !curves.length) && (
        <div className="pd-import">
          <label>
            Paste futures CSV
            <textarea
              rows={7}
              value={text}
              autoComplete="off"
              spellCheck={false}
              placeholder={futuresHeader}
              onChange={(e) => {
                if (e.target.value.length > maxImportChars) {
                  edit('')
                  fail('Use up to 90,000 characters. Nothing was imported.')
                  return
                }
                edit(e.target.value)
                fail('')
              }}
            />
          </label>
          <div>
            <code>{futuresHeader}</code>
            <p>
              Start with the header above. Use a slash root such as /ES, a YYYY-MM-DD observation date
              and a YYYY-MM contract month. Enter prices in the product’s quote units.
            </p>
            <p>
              Supply last for every month. Only {today} ET can include a mark. Keep the final comma for a
              blank mark. Include 2–120 months per root and date, up to 10 curves over 10 years.
            </p>
            <p>
              Only paste market data. Changing the desk symbol, switching modes or leaving clears these
              observations.
            </p>
            <button className="tw-primary" disabled={!text.trim()} onClick={apply}>
              {curves.length ? 'Replace curves' : 'Load curves'}
            </button>
            {error && (
              <p className="pd-warn" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
      {!!curves.length && (
        <>
          <div className="pd-toolbar">
            <label>
              Price axis
              <select
                value={relative ? 'relative' : 'raw'}
                onChange={(e) => percent(e.target.value === 'relative')}
              >
                <option value="raw">Absolute</option>
                <option value="relative">% from first month</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={ordinal}
                onChange={(e) => {
                  lock(e.target.checked)
                  choose(null)
                }}
              />
              Lock time axis
            </label>
            <label>
              <input type="checkbox" checked={delta} onChange={(e) => differences(e.target.checked)} />
              Delta subgraph
            </label>
          </div>
          <div className="pd-grid">
            <div className="pd-plots">
              {data.axis.length ? (
                <>
                  <div className="tw-panel pd-chart">
                    <h3>
                      {ordinal ? 'Contract number' : 'Contract month'} · {data.labels[index]}
                      <small>{relative ? '% from first selected month' : 'Imported price units'}</small>
                    </h3>
                    <ProductDepthPlot
                      title="Futures price"
                      axis={data.axis}
                      labels={data.labels}
                      curves={data.plotted}
                      cursor={index}
                      inspect={inspect}
                      percent={relative}
                    />
                    {data.plotted.map((c) => (
                      <div key={c.label} className="pd-price">
                        <b style={{ color: c.color }}>{c.label}</b>
                        <span>{c.samples[index]?.month ?? 'No contract'}</span>
                        {c.blocked ? (
                          <span className="pd-warn">Needs a positive first price</span>
                        ) : (
                          <strong>{depthNumber(c.values[index], relative)}</strong>
                        )}
                      </div>
                    ))}
                    {!relative &&
                      new Set(curves.filter((c) => !c.hidden).map((c) => c.root)).size > 1 && (
                        <p className="tw-note pd-warn">
                          Quote units may differ by root. Use percent to compare shapes.
                        </p>
                      )}
                  </div>
                  {delta && (
                    <div className="tw-panel pd-chart">
                      <h3>
                        Last price difference <small>Newest visible date minus earlier date</small>
                      </h3>
                      <ProductDepthPlot
                        title="Futures delta"
                        axis={data.axis}
                        labels={data.labels}
                        curves={data.differences}
                        cursor={index}
                        inspect={inspect}
                        bars
                      />
                      {data.differences.map((c) => (
                        <div key={c.label} className="pd-price">
                          <b style={{ color: c.color }}>{c.label}</b>
                          <strong>{depthNumber(c.values[index])}</strong>
                        </div>
                      ))}
                      <p className="tw-note">
                        Uses raw last prices for matching roots and delivery months on two dates. Locked
                        positions follow the earlier curve’s order.
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <p className="tw-note" role="status">
                  All curves hidden. Show a curve to inspect it.
                </p>
              )}
            </div>
            <aside className="tw-panel pd-futures">
              <h3>
                Curves <small>{curves.length} / 10</small>
              </h3>
              {eligible.map((c) => (
                <CurveRow
                  key={curveId(c)}
                  curve={c}
                  today={today}
                  change={(patch) => set(eligible.map((v) => (v === c ? { ...c, ...patch } : v)))}
                  remove={() => {
                    set(eligible.filter((v) => v !== c))
                    fail('')
                  }}
                />
              ))}
            </aside>
          </div>
          <p className="tw-note">
            Dots are supplied observations. Gaps indicate unavailable values. Tap or hover, or move
            through the curve with arrow keys. No smoothing or estimated ticks.
          </p>
        </>
      )}
    </>
  )
}
