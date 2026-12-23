import { useState } from 'react'
import type { CompanyResponse } from '../../shared/company.ts'
import type { Quote } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { compact, signed, time, tone, unitPrice } from '../lib/format.ts'
import {
  basis,
  initialDrivers,
  splitSegment,
  combineLast,
  forecast,
  type Basis,
  type Segment,
} from './valuation.ts'
import './valuation.css'

const colors = ['var(--blue)', 'var(--gold)', 'var(--brand)', '#c197ff']
const numeric = {
  type: 'text',
  inputMode: 'decimal',
  maxLength: 16,
  autoComplete: 'off',
  spellCheck: false,
} as const

export function Valuation({
  data,
  quote,
  close,
}: {
  data: CompanyResponse
  quote?: Quote
  close: () => void
}) {
  // Freeze the inputs for one editing session. A tick cannot change the user's comparison mid-edit.
  const [base] = useState(() => basis(data, quote))
  return (
    <Dialog title={data.symbol + ' · Valuation model'} wide close={close}>
      <div className="modal-body co-drivers">
        {base ? (
          <Workbench base={base} source={data.source === 'demo' ? 'Simulated' : 'Aries'} />
        ) : (
          <p role="status">
            This model needs positive revenue, net income or loss and positive diluted shares in the
            latest annual filing.{' '}
            {data.income.status === 'restricted'
              ? 'Aries has not granted access to the income statement.'
              : 'No complete annual base is available for this symbol.'}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Workbench({ base, source }: { base: Basis; source: string }) {
  const [inputs, change] = useState(() => initialDrivers(base))
  const [metric, setMetric] = useState('revenue')
  const { years, multiple, dilution, segments } = inputs
  const { error, points } = forecast(base, inputs)
  const end = points.at(-1)
  const quote = base.price
  const delta = quote && end?.value != null ? +(100 * (end.value / quote.last - 1)).toFixed(2) : null
  const max = Math.max(1, base.revenue, ...points.map((p) => p.revenue))
  const edit = (index: number, patch: Partial<Segment>) =>
    change({ ...inputs, segments: segments.map((s, i) => (i === index ? { ...s, ...patch } : s)) })
  return (
    <>
      <div className="co-base">
        <span>
          <b>
            {source} · FY {base.year}
          </b>{' '}
          · Period ended {base.period} · Filed {base.filed} · {base.currency || 'Currency unknown'}
        </span>
        <button
          type="button"
          onClick={() => {
            change(initialDrivers(base))
            setMetric('revenue')
          }}
        >
          Reset model
        </button>
      </div>
      <div className="co-output" aria-live="polite">
        <div>
          <span>Reference price</span>
          <b>{unitPrice(quote?.last)}</b>
          <small>
            {quote
              ? quote.day + ' · ' + (quote.at ? time(quote.at) + ' ET' : 'Close')
              : 'No matching USD quote'}
          </small>
        </div>
        <div>
          <span>FY {base.year + years} revenue</span>
          <b>{compact(end?.revenue)}</b>
          <small>Base {compact(base.revenue)}</small>
        </div>
        <div>
          <span>FY {base.year + years} earnings / share</span>
          <b>{unitPrice(end?.eps)}</b>
          <small>Base {unitPrice(base.eps)}</small>
        </div>
        <div>
          <span>Modeled price · FY {base.year + years}</span>
          <b data-testid="modeled-price">{unitPrice(end?.value)}</b>
          <small className={tone(delta)}>
            {delta === null ? 'Scenario only' : signed(delta, '%') + ' vs reference'}
          </small>
        </div>
      </div>
      <div className="co-tuning">
        <label>
          Horizon{' '}
          <select value={years} onChange={(e) => change({ ...inputs, years: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7].map((y) => (
              <option key={y} value={y}>
                {y} year{y > 1 ? 's' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Price / earnings{' '}
          <input
            {...numeric}
            placeholder="Enter P/E"
            value={multiple}
            onChange={(e) => change({ ...inputs, multiple: e.target.value })}
          />
        </label>
        <label>
          Share change / yr %{' '}
          <input
            {...numeric}
            value={dilution}
            onChange={(e) => change({ ...inputs, dilution: e.target.value })}
          />
        </label>
      </div>
      <div className="co-base">
        <strong>Revenue drivers</strong>
        <select
          aria-label="Segment contribution"
          value={metric}
          onChange={(e) => setMetric(e.target.value)}
        >
          <option value="revenue">FY {base.year + years} revenue mix</option>
          <option value="price">FY {base.year + years} price contribution</option>
        </select>
        {segments.length > 1 && (
          <button type="button" onClick={() => change({ ...inputs, segments: combineLast(segments) })}>
            Merge last
          </button>
        )}
        <button
          type="button"
          disabled={splitSegment(segments) === segments}
          onClick={() => change({ ...inputs, segments: splitSegment(segments) })}
        >
          Add segment
        </button>
      </div>
      {segments.map((s, i) => (
        <div className="co-segment" key={i}>
          <label>
            <span>
              <i style={{ background: colors[i] }} />
              Segment {i + 1}
            </span>
            <input
              type="text"
              aria-label={'Segment ' + (i + 1) + ' name'}
              value={s.name}
              maxLength={32}
              autoComplete="off"
              onChange={(e) => edit(i, { name: e.target.value })}
            />
          </label>
          <label>
            Base weight %
            <input
              {...numeric}
              aria-label={'Segment ' + (i + 1) + ' revenue weight'}
              readOnly={segments.length === 1}
              value={s.weight}
              onChange={(e) => edit(i, { weight: e.target.value })}
            />
          </label>
          <label>
            Growth / yr %
            <input
              {...numeric}
              aria-label={'Segment ' + (i + 1) + ' annual growth'}
              value={s.growth}
              onChange={(e) => edit(i, { growth: e.target.value })}
            />
          </label>
          <label>
            Net margin %
            <input
              {...numeric}
              aria-label={'Segment ' + (i + 1) + ' net margin'}
              value={s.margin}
              onChange={(e) => edit(i, { margin: e.target.value })}
            />
          </label>
          <div className="co-adjust">
            <output aria-label={'Segment ' + (i + 1) + ' contribution'}>
              {metric === 'price'
                ? unitPrice(end?.values?.[i]) + ' / share'
                : end && end.revenue > 0
                  ? ((end.contributions[i] * 100) / end.revenue).toFixed(2) + '% of revenue'
                  : '—'}
            </output>
            <input
              type="range"
              aria-label={'Adjust segment ' + (i + 1) + ' growth'}
              min={-100}
              max={Math.max(100, Math.min(500, Number(s.growth) || 0))}
              step={1}
              style={{ accentColor: colors[i] }}
              value={Number(s.growth) || 0}
              onChange={(e) => edit(i, { growth: e.target.value })}
            />
            <span>Annual growth</span>
          </div>
        </div>
      ))}
      <p>
        Segments are your assumptions. Adding one splits the last weight in half and copies its rates.
        Merging uses the previous rates.{' '}
        {metric === 'price' &&
          'Price contributions apply the same P/E to each segment’s earnings per share.'}
      </p>
      {(error || !end?.value) && (
        <p role="status">
          {error ||
            (end && end.eps <= 0
              ? 'A price requires positive modeled earnings.'
              : 'Enter a positive P/E to model a price.')}
        </p>
      )}
      {points.length > 0 && (
        <div className="co-output-table">
          <table aria-label="Valuation by year">
            <thead>
              <tr>
                <th>FY</th>
                <th>Revenue mix</th>
                <th>Revenue</th>
                <th>Net income</th>
                <th>EPS</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>{base.year}</th>
                <td>
                  <div className="co-stack">
                    <span
                      style={{ background: 'var(--muted)', width: (base.revenue * 100) / max + '%' }}
                    />
                  </div>
                </td>
                <td>{compact(base.revenue)}</td>
                <td>{compact(base.net)}</td>
                <td>{unitPrice(base.eps)}</td>
                <td>—</td>
              </tr>
              {points.map((p) => (
                <tr key={p.year}>
                  <th>{p.year}</th>
                  <td>
                    <div className="co-stack">
                      {p.contributions.map((n, i) => (
                        <span
                          key={i}
                          style={{ background: colors[i], width: (n * 100) / max + '%' }}
                          title={(segments[i].name || 'Segment ' + (i + 1)) + ' · ' + compact(n)}
                        />
                      ))}
                    </div>
                  </td>
                  <td>{compact(p.revenue)}</td>
                  <td>{compact(p.net)}</td>
                  <td>{unitPrice(p.eps)}</td>
                  <td>{unitPrice(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p>
        Each segment compounds from its share of base revenue. Its net margin applies each year. Modeled
        EPS divides total net income by diluted shares ({compact(base.shares)} at the start) adjusted for
        annual share changes. Price equals modeled EPS × P/E.
      </p>
      <p>
        {base.multiple && 'Starting P/E uses the reference price divided by modeled base EPS. '}The price
        snapshot stays fixed until you reopen this model. Results exclude discounts and dividends.
        Scenarios are hypothetical.
      </p>
    </>
  )
}
