import { providerLabel } from '../lib/workstationTransport.ts'
import { ChartCandlestick, Layers2 } from 'lucide-react'
import { time, timestamp } from '../lib/format.ts'
import type { DiscoveryProps } from './market.ts'
import './discovery.css'

export function Scope({
  lists,
  universe,
  scope,
  onScope,
}: Pick<DiscoveryProps, 'lists' | 'universe'> & { scope: string; onScope: (value: string) => void }) {
  return (
    <select
      className="dc-scope"
      value={scope}
      onChange={(e) => onScope(e.target.value)}
      aria-label="Symbol universe"
    >
      <option value="">All covered ({new Set(universe).size})</option>
      {scope && !lists.some((l) => l.name === scope) && (
        <option value={scope} disabled>
          Missing list · {scope}
        </option>
      )}
      <optgroup label="Watchlists">
        {lists.map((item) => (
          <option value={item.name} key={item.name}>
            {item.name} ({item.symbols.length})
          </option>
        ))}
      </optgroup>
    </select>
  )
}

export function Snapshot({
  source,
  asOf,
  loading,
  closeDate,
  error,
  covered,
  total,
  failed,
}: Pick<DiscoveryProps, 'source' | 'asOf' | 'loading' | 'error' | 'closeDate'> & {
  covered: number
  total: number
  failed?: boolean
}) {
  return (
    <div className="dc-status">
      <span title="Only covered symbols with a last price can be evaluated">
        {loading && covered < total ? 'Loading ' : ''}
        {covered}/{total} {closeDate ? 'closes' : 'priced'}
      </span>
      <span className="dc-dot" />
      <span title={asOf > 0 ? 'Quote snapshot ' + timestamp(asOf) : 'No quote snapshot yet'}>
        {source !== 'demo' ? providerLabel : 'Demo'}{' '}
        {closeDate
          ? '· ' + closeDate
          : asOf > 0
            ? '· ' + time(asOf) + ' ET'
            : loading
              ? '· Loading…'
              : ''}
      </span>
      {error && (
        <strong role="status" title={error}>
          {covered ? 'Incomplete refresh' : 'Data unavailable'}
        </strong>
      )}
      {failed && <strong role="status">Unsaved changes</strong>}
    </div>
  )
}

export function OpenActions({ symbol, onOpen }: Pick<DiscoveryProps, 'onOpen'> & { symbol: string }) {
  return (
    <span className="dc-open">
      <button
        type="button"
        title={'Open ' + symbol + ' chart'}
        aria-label={'Open ' + symbol + ' chart'}
        onClick={(e) => {
          e.stopPropagation()
          onOpen(symbol, 'Charts')
        }}
      >
        <ChartCandlestick size={15} />
        <span>Chart</span>
      </button>
      <button
        type="button"
        title={'Open ' + symbol + ' options'}
        aria-label={'Open ' + symbol + ' options'}
        onClick={(e) => {
          e.stopPropagation()
          onOpen(symbol, 'Options')
        }}
      >
        <Layers2 size={15} />
        <span>Options</span>
      </button>
    </span>
  )
}
