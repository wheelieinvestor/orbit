import { marketName } from '../../shared/model.ts'
import { useState } from 'react'
import { ArrowUpRight, Unlink } from 'lucide-react'
import type { OptionContract, Source } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { now } from '../lib/format.ts'
import { PayoffPlot } from './PayoffPlot.tsx'
import {
  boards,
  channelNumbers,
  color,
  exactQuote,
  quoteLeg,
  type Channel,
  type ContractTarget,
  type Targets,
} from './contractLinks.ts'
import { decimal, ivText, money, price, strikeText, timestamp } from './display.ts'
import { expirationTime, profile, type Direction, type Leg } from './payoff.ts'
import './contractLinks.css'

interface Props {
  board: (typeof boards)[Source]
  source: Source
  targets: Targets
  symbol: string
  date: string
  dates: string[]
  contracts: Map<string, OptionContract>
  spot: number | null
  asOf: number
  ready: boolean
  replacing: boolean
  replacingShares: boolean
  onDate: (date: string) => void
  onOpenChain?: (symbol: string, date: string) => void
  onStage: (leg: Leg) => void
}

const badge = (t: ContractTarget) =>
  t.underlying + ' ' + strikeText(t.strike) + (t.type === 'put' ? 'P' : 'C')
export function ContractLinks(props: Props) {
  const { targets, board, symbol, date, contracts } = props
  const [selection, show] = useState<{ channel: Channel; expected: ContractTarget } | null>(null)
  const selected = selection ? targets[selection.channel] : undefined
  const buttons = channelNumbers.map((n) => {
    const t = targets[n]
    if (!t) return null
    const c = exactQuote(t, symbol, date, contracts)
    return (
      <button
        type="button"
        key={n}
        title={'Option link ' + n + ' · ' + t.code}
        aria-label={'Inspect option link ' + n}
        aria-pressed={selection?.channel === n}
        onClick={() => show({ channel: n, expected: t })}
      >
        <b style={{ color: color(n) }}>{n}</b> {badge(t)} <span>{t.expiration}</span>
        {c && props.ready && (
          <span className="oc-link-price">
            {price(c.bid)} / {price(c.ask)}
          </span>
        )}
      </button>
    )
  })
  return (
    <>
      <div role="group" aria-label="Linked options" className="oc-sent">
        <span>Links</span>
        {buttons}
      </div>
      {selection && selected && (
        <Dialog title={'Option link ' + selection.channel} wide close={() => show(null)}>
          <div className="oc-dialog oc-receiver">
            <div className="oc-receiver-head">
              <div className="oc-sent">{buttons}</div>
              <button
                type="button"
                aria-label={'Clear link ' + selection.channel}
                title={'Clear link ' + selection.channel}
                disabled={selection.expected !== selected}
                onClick={() => {
                  board.clear(selection.channel, selected)
                  show(null)
                }}
              >
                <Unlink size={14} />
              </button>
            </div>
            {selection.expected === selected ? (
              <ContractView
                {...props}
                key={selected.code}
                channel={selection.channel}
                target={selected}
                close={() => show(null)}
              />
            ) : (
              <div role="status">
                This link changed to {selected.code}.{' '}
                <button
                  type="button"
                  onClick={() => show({ channel: selection.channel, expected: selected })}
                >
                  Review new contract
                </button>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}

function ContractView({
  target: t,
  channel,
  board,
  source,
  symbol,
  date,
  dates,
  contracts,
  spot,
  asOf,
  ready,
  replacing,
  replacingShares,
  onDate,
  onOpenChain,
  onStage,
  close,
}: Props & { target: ContractTarget; channel: Channel; close: () => void }) {
  const [side, choose] = useState<Direction>('buy')
  const [problem, say] = useState('')
  const c = exactQuote(t, symbol, date, contracts)
  const observed = side === 'buy' ? c?.askTime : c?.bidTime
  const old = observed != null && observed > 0 && asOf - observed > 900
  const leg = c && ready ? quoteLeg(t, c, side, asOf) : null
  const summary = leg ? profile([leg]) : null
  const matching = t.underlying === symbol
  const jump = matching ? date !== t.expiration && dates.includes(t.expiration) : !!onOpenChain
  const expired = asOf >= expirationTime(t.expiration)
  function stage() {
    if (!leg || !c || !ready || board.current().targets[channel] !== t) return
    const check = quoteLeg(t, c, side, source !== 'demo' ? now() : asOf)
    if (!check || check.price !== leg.price) {
      say('Contract or quote changed. Review the chain again.')
      return
    }
    onStage(check)
    close()
  }
  return (
    <>
      <div className="oc-summary">
        <strong>{t.code}</strong>
        <span>
          {t.expiration} · {t.type === 'call' ? 'Call' : 'Put'} ·{' '}
          {t.multiplier === null ? 'Multiplier unknown' : t.multiplier + '×'}
        </span>
      </div>
      {jump && !expired ? (
        <div className="oc-actions">
          <button
            type="button"
            onClick={() => {
              if (board.current().targets[channel] !== t) return
              if (matching) onDate(t.expiration)
              else onOpenChain?.(t.underlying, t.expiration)
              close()
            }}
          >
            Open {t.underlying} · {t.expiration} <ArrowUpRight size={14} />
          </button>
          <span>Open its chain, then inspect this link again.</span>
        </div>
      ) : !c || !ready || expired ? (
        <p role="status">
          {expired
            ? 'This contract has expired.'
            : !matching
              ? 'Load ' + t.underlying + ' in this view to inspect the contract.'
              : 'Exact contract unavailable. Check the date, deliverable and chain.'}
        </p>
      ) : (
        <>
          <div className="oc-link-market">
            <button type="button" onClick={() => choose('sell')} aria-pressed={side === 'sell'}>
              Sell · Bid {price(c.bid)}
            </button>
            <button type="button" onClick={() => choose('buy')} aria-pressed={side === 'buy'}>
              Buy · Ask {price(c.ask)}
            </button>
            <span>
              Delta {decimal(c.delta, 3)} · IV {ivText(c.iv)}
            </span>
          </div>
          <span className={old ? 'oc-caution' : ''}>
            {source === 'demo' ? 'Simulated' : marketName(source)} · {side === 'buy' ? 'Ask' : 'Bid'} ·{' '}
            {timestamp(observed)}
            {old ? ' · Over 15 min old' : ''}
          </span>
          {summary && leg ? (
            <>
              <div className="oc-link-stats">
                <span>
                  {side === 'buy' ? 'Debit' : 'Credit'} <b>{money(Math.abs(summary.outlay))}</b>
                </span>
                <span>
                  Max gain <b>{money(summary.maxGain)}</b>
                </span>
                <span>
                  Max loss <b>{money(summary.maxLoss)}</b>
                </span>
              </div>
              <div className="op-workspace oc-link-graph">
                <PayoffPlot
                  key={side}
                  legs={[leg]}
                  shares={null}
                  spot={spot}
                  summary={summary}
                  scenario={{ years: 0, flatIv: null, ivShift: 0, rate: 0, yieldRate: 0 }}
                  date="Expiry"
                />
              </div>
              <div className="oc-actions">
                <button className="action" type="button" onClick={stage}>
                  {replacing ? 'Replace simulated legs' : 'Use in risk profile'}
                </button>
                <span>
                  One simulated {t.type}
                  {replacingShares && ' · Replaces shares and options'}
                  {leg.assumedMultiplier ? ' · Assumes 100 shares' : ''} · No order sent
                </span>
              </div>
              {problem && <p role="status">{problem}</p>}
            </>
          ) : (
            <p role="status">No usable quote for this side. Choose the other side or check the chain.</p>
          )}
        </>
      )}
    </>
  )
}
