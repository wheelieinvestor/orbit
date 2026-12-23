import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { references, venueMatches, type Instrument } from './venueCodes.ts'
import './venueCodes.css'

export function VenueCodes({ start = 'Stocks', reported }: { start?: Instrument; reported?: string }) {
  const [open, toggle] = useState(false)
  return (
    <>
      <button type="button" className="venue-open" onClick={() => toggle(true)}>
        Exchange codes
      </button>
      {open && <Lookup start={start} reported={reported} close={() => toggle(false)} />}
    </>
  )
}

function Lookup({
  start,
  reported,
  close,
}: {
  start: Instrument
  reported?: string
  close: () => void
}) {
  const [group, pick] = useState(start)
  const [query, search] = useState(reported ?? '')
  const rows = venueMatches(group, query)
  const plan = group === 'Stocks' ? 'UTP' : 'OPRA'
  return (
    <Dialog title="Exchange codes" close={close} wide>
      <div className="modal-body venue-codes">
        <div className="venue-filter">
          <select
            aria-label="Instrument type"
            value={group}
            onChange={(e) => pick(e.target.value as Instrument)}
          >
            <option>Stocks</option>
            <option>Options</option>
          </select>
          <input
            data-focus={window.innerWidth > 680 || undefined}
            type="text"
            role="searchbox"
            aria-label="Find code or exchange"
            maxLength={48}
            placeholder="Letter or exchange"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <button type="button" className="subtle" disabled={!query} onClick={() => search('')}>
            Clear
          </button>
        </div>
        <p>
          {reported && (
            <>
              Reported code <b>{reported}</b>.{' '}
            </>
          )}
          A letter can mean different things across feeds. Some desktop labels are historical. Check the
          provider’s convention before interpreting a code.
        </p>
        <div
          key={group + query}
          className="venue-table"
          role="region"
          aria-label="Code comparison"
          tabIndex={0}
        >
          <table aria-label={group + ' exchange codes'}>
            <thead>
              <tr>
                <th scope="col">Code</th>
                <th scope="col">thinkorswim</th>
                <th scope="col">{plan} ID</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ code, display, feed }) => (
                <tr key={code}>
                  <th scope="row">{code}</th>
                  <td>{display ?? '—'}</td>
                  <td>{feed ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p role="status">
              No match for this instrument. Try one letter, a different name or the other instrument.
            </p>
          )}
        </div>
        <small>
          — means no entry in that reference. A message identifier alone cannot establish where an order
          filled.
        </small>
        <div className="venue-links">
          <a
            href={references.schwab}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            Schwab labels <ArrowUpRight size={13} />
          </a>
          <a
            href={references[group]}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            {plan} specification <ArrowUpRight size={13} />
          </a>
        </div>
      </div>
    </Dialog>
  )
}
