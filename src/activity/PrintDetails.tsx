import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { OptionPrint } from '../../shared/activity.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import type { ScanTransfer } from '../desktop/derivativeScan.ts'
import { chainOptions } from '../lib/data.ts'
import { money, shareValue } from '../lib/format.ts'
import { Dialog } from '../components/Core.tsx'
import { VenueCodes } from '../guide/VenueCodes.tsx'
import { expirationTime } from '../options/payoff.ts'
import { contractLabel, dte, exactTransfer, ratio } from './model.ts'

export interface ActivityProps extends DiscoveryProps {
  onOpenChain: (symbol: string, date: string) => void
  onOpenContracts: (draft: ScanTransfer) => void
}
export function PrintDetails({
  print: p,
  source,
  onOpen,
  onOpenChain,
  onOpenContracts,
  asOf,
  unusual,
  close,
}: Pick<ActivityProps, 'source' | 'onOpen' | 'onOpenContracts' | 'onOpenChain' | 'asOf'> & {
  print: OptionPrint
  unusual: boolean
  close: () => void
}) {
  const [requested, request] = useState(false)
  const expired = expirationTime(p.contract.expiry) <= asOf
  const { data, error, isFetching, refetch } = useQuery({
    ...chainOptions(source, p.symbol, p.contract.expiry),
    enabled: requested && !expired,
    refetchOnWindowFocus: false,
    refetchInterval: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const listed =
    requested && !expired && !isFetching && !error && data?.source === source ? data.data : []
  const long = exactTransfer(p, source, listed, asOf, 'buy')
  const short = exactTransfer(p, source, listed, asOf, 'sell')
  const qty = (n: number | null) => n?.toLocaleString('en-US') ?? '—'
  const stats = [
    ['Contracts', qty(p.size)],
    [unusual ? 'Average price' : 'Price', shareValue(p.price)],
    [unusual ? 'Trade value' : 'Reported cost', money(p.value)],
    ['Underlying', shareValue(p.spot)],
    [unusual ? 'Bid at execution' : 'Reported bid', shareValue(p.bid)],
    [unusual ? 'Ask at execution' : 'Reported ask', shareValue(p.ask)],
    ['Activity', p.kind],
    ['Days to expiry at trade', String(dte(p))],
    ...(!unusual
      ? [
          ['Contract volume', qty(p.volume)],
          ['Open interest', qty(p.interest)],
          ['Volume / OI', ratio(p)?.toFixed(2) ?? '—'],
          ['Execution estimate', p.execution ? 'At ' + p.execution.toLowerCase() : '—'],
          ['Trade count', qty(p.trades)],
          ['Exchange', p.venue ?? '—'],
        ]
      : []),
  ]
  return (
    <Dialog title={p.symbol + ' · ' + contractLabel(p)} close={close}>
      <div className="modal-body oa-detail">
        <div className="oa-id">
          <strong>{p.contract.code}</strong>
          <span>
            {p.day} · {p.time} {source === 'demo' || unusual ? 'ET' : 'provider time'}
          </span>
        </div>
        <p>
          {source === 'demo'
            ? 'Simulated example'
            : unusual
              ? 'Aries · Delayed activity'
              : 'Aries · Reported activity, may be delayed'}
        </p>
        <dl>
          {stats.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p>
          {unusual
            ? 'Bid and ask are reported at execution.'
            : 'Bid and ask are reported quotes. Execution location is the provider’s estimate.'}{' '}
          A print cannot establish the trader’s intent or whether a position opened or closed.
        </p>
        <div className="oa-detail-actions">
          {!unusual && p.venue && <VenueCodes start="Options" reported={p.venue} />}
          <button className="subtle" onClick={() => onOpen(p.symbol, 'Charts')}>
            Chart {p.symbol}
          </button>
          <button
            className="subtle"
            onClick={() =>
              expired ? onOpen(p.symbol, 'Options') : onOpenChain(p.symbol, p.contract.expiry)
            }
          >
            {expired ? 'Open current chain' : 'Open chain'}
          </button>
        </div>
        {expired ? (
          <p>Expired contract. The current chain has different expirations.</p>
        ) : (
          <>
            <p>
              Check this exact contract against the listed chain. Simulate one contract at a current
              quote, independent of the reported trade size or price.
            </p>
            <div className="oa-detail-actions">
              <button
                className="subtle"
                disabled={isFetching || !asOf}
                onClick={() => (requested ? void refetch() : request(true))}
              >
                {requested ? 'Refresh listing' : 'Check listing'}
              </button>
              {(
                [
                  ['Analyze long', long],
                  ['Analyze short', short],
                ] as const
              ).map(([label, draft]) => (
                <button
                  key={label}
                  className="action"
                  disabled={!draft}
                  onClick={() => {
                    if (draft) {
                      close()
                      onOpenContracts(draft)
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {isFetching ? (
              <p role="status">Checking chain…</p>
            ) : requested && (error || (!long && !short)) ? (
              <p role="alert">
                {error?.message ??
                  'No unambiguous listing with a multiplier and usable quote. Your draft is unchanged.'}
              </p>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  )
}
