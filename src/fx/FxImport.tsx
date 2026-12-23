import { useEffect, useRef, useState } from 'react'
import { useFx, type FxKey } from './session.ts'
import { limitBytes, parseMap, parseRates, ratesTemplate, spotTemplate } from './model.ts'

export function FxImport({ kind }: { kind: FxKey }) {
  const { state, update, claim } = useFx()
  const [message, tell] = useState('')
  const [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const active = useRef(0)
  useEffect(
    () => () => {
      active.current++
    },
    [],
  )
  const spot = kind === 'map'
  const title = spot ? 'currency map' : 'financing rates'
  const data = state[kind]
  function reset(simulated: boolean) {
    active.current++
    claim(kind)
    tell('')
    wait(false)
    update(
      spot ? { map: simulated ? undefined : null } : { rates: simulated ? undefined : null, day: '' },
    )
  }
  async function read(file: File) {
    const id = ++active.current
    const current = claim(kind)
    wait(true)
    tell('')
    try {
      if (file.size > limitBytes) throw Error('Choose a CSV file up to 512 KiB.')
      const text = await file.text().catch(() => {
        throw Error('Unable to read this file.')
      })
      if (id !== active.current || !current()) return
      update(spot ? { map: parseMap(text) } : { rates: parseRates(text), day: '' })
    } catch (err) {
      if (id === active.current && current()) tell(err instanceof Error ? err.message : 'Invalid CSV.')
    } finally {
      if (id === active.current) wait(false)
    }
  }
  return (
    <>
      <div className="fx-file">
        <a
          href={'data:text/csv;charset=utf-8,' + encodeURIComponent(spot ? spotTemplate : ratesTemplate)}
          download={spot ? 'orbit-fx-map-simulation.csv' : 'orbit-financing-simulation.csv'}
        >
          CSV template
        </a>
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Reading…' : 'Load CSV'}
        </button>
        <input
          hidden
          ref={input}
          type="file"
          aria-label={'Local ' + title + ' CSV'}
          accept="text/csv,.csv"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void read(file)
          }}
        />
        {data !== undefined && (
          <button type="button" onClick={() => reset(true)}>
            Use simulation
          </button>
        )}
        {data !== null && (
          <button type="button" onClick={() => reset(false)}>
            {data ? 'Clear file' : 'Clear'}
          </button>
        )}
      </div>
      {message && (
        <div role="alert" className="fx-issue">
          {message} The prior selection is unchanged.
        </div>
      )}
      {data === null && (
        <div className="fx-empty">
          <h3>{spot ? 'Compare eight currencies' : 'Review daily rollover amounts'}</h3>
          <p>
            {spot
              ? 'Load one synchronized USD snapshot with an earlier reference for each currency.'
              : 'Load dated USD amounts per base unit and closing prices for the pairs you want to review.'}
          </p>
          <p>
            Use the template to see the required fields. Files stay on this page. This tool has no live
            Aries FX feed.
          </p>
        </div>
      )}
    </>
  )
}
