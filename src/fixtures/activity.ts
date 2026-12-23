import {
  activityKinds,
  activityIssue,
  boardSize,
  type ActivitySelection,
  type OptionPrint,
  type OptionActivity,
} from '../../shared/activity.ts'
import { parseSeries } from '../../shared/optionHistory.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { DEMO_TIME, demoChain, demoQuote } from './demo.ts'

const wallClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
function selection(q: URLSearchParams, source: 'demo', today: string): ActivitySelection {
  const fields = ['source', 'feed', 'symbols', 'from', 'to', 'page']
  const feed = q.get('feed'),
    page = q.get('page'),
    symbols = q.get('symbols')
  if (
    q.size !== fields.length ||
    fields.some((k) => q.getAll(k).length !== 1) ||
    q.get('source') !== source ||
    (feed !== 'board' && feed !== 'unusual') ||
    !page ||
    !/^(0|[1-9]\d?)$/.test(page)
  )
    throw new Error('Invalid options query.')
  const intent = {
    feed,
    from: q.get('from')!,
    to: q.get('to')!,
    page: Number(page),
    symbols: symbols ? symbols.split(',') : [],
  } as ActivitySelection
  if (activityIssue(intent, today)) throw new Error('Invalid options query.')
  return intent
}
export function demoActivity(q: URLSearchParams): OptionActivity {
  const day = tradingDay(DEMO_TIME)
  const request = selection(q, 'demo', day)
  const unusual = request.feed === 'unusual'
  const symbols = request.symbols.length
    ? request.symbols
    : ['NVDA', 'SPY', 'AAPL', 'TSLA', 'AMD', 'QQQ']
  const prints: OptionPrint[] = []
  if (!request.page && (!request.from || (day >= request.from && day <= request.to))) {
    const perSymbol = Math.min(12, Math.floor(boardSize / symbols.length))
    for (const [idx, symbol] of symbols.entries()) {
      const quote = demoQuote(symbol)
      if (!quote?.last) continue
      const chain = demoChain(symbol, '2027-01-15')
      for (let i = 0; i < perSymbol; i++) {
        const start = Math.floor(chain.length / 2) - 6
        // Add two repeat prints for the per-contract view while keeping the
        // aggregate size under the simulated series' daily volume.
        const repeat = chain[start + i - 4]
        const sample =
          (i === 4 || i === 5) && (repeat?.volume ?? 0) >= (i === 4 ? 700 : 1600)
            ? repeat
            : chain[start + i]
        const contract = parseSeries(sample?.symbol)
        if (!contract || !sample || !sample.last || !sample.volume) continue
        const size = Math.min(
          sample.volume,
          [450, 1100, 325, 2000, 250, 500, 125, 1200, 50, 3200, 60, 800][i],
        )
        const at = DEMO_TIME - 60 - (i * symbols.length + idx) * 112
        const execution = unusual ? null : (['Ask', 'Mid', 'Bid'] as const)[i % 3]
        const price =
          (execution === 'Ask' ? sample.ask : execution === 'Bid' ? sample.bid : sample.last) ||
          sample.last
        prints.push({
          symbol,
          contract,
          day,
          time: wallClock.format(at * 1000),
          kind: activityKinds[i % 4],
          size,
          execution,
          value: Math.round(size * price * 10000) / 100,
          price,
          bid: sample.bid,
          ask: sample.ask,
          spot: quote.last,
          volume: unusual ? null : sample.volume,
          interest: unusual ? null : sample.openInterest,
          trades: unusual ? null : i % 4 === 0 ? 5 : 1,
          venue: unusual ? null : ['CBOE', 'ARCA', 'ISE'][i % 3],
        })
      }
    }
  }
  return { selection: request, prints, skipped: 0, more: false }
}
