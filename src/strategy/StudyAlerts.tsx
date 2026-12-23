import { useState } from 'react'
import { BellRing } from 'lucide-react'
import type { Interval, Source } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { timestamp, unitPrice } from '../lib/format.ts'
import { maxLength, study } from './script.ts'
import { useFormulas } from './formulas.ts'
import { enabled, maxFeeds, maxRules, type StudyDirection } from './alertRules.ts'
import type { StudyControl } from './useStudyAlerts.ts'
import './formula.css'
import './studyAlerts.css'
const templates = [
  { id: 'builtin-rsi', name: 'RSI (14)', code: 'plot strength = RSI(14);', threshold: '70' },
  {
    id: 'builtin-cross',
    name: 'Price vs EMA (20)',
    code: 'plot distance = close - ExpAverage(close, 20);',
    threshold: '0',
  },
  { id: 'builtin-macd', name: 'MACD difference', code: 'plot diff = MACD().Diff;', threshold: '0' },
  {
    id: 'builtin-breakout',
    name: 'Prior 20-bar high',
    code: 'plot breakout = close - Highest(high, 20)[1];',
    threshold: '0',
  },
  {
    id: 'builtin-volume',
    name: 'Relative volume',
    code: 'plot rvol = volume / Average(volume, 20)[1];',
    threshold: '2',
  },
  {
    id: 'builtin-call',
    name: 'Alert · Above average volume',
    code: 'def typical = Average(volume, 20)[1];\nAlert(volume > typical, "Above average volume", Alert.BAR, Sound.Ding);',
    threshold: '0',
  },
]
function choices(code: string, interval: Interval) {
  try {
    const parsed = study(code, [], interval)
    const titles = parsed.plots.map((p) => p.name)
    const calls = parsed.alerts ?? []
    return {
      titles,
      calls,
      error: titles.length || calls.length ? '' : 'Add a plot or Alert condition to watch.',
    }
  } catch (e) {
    return { titles: [], calls: [], error: e instanceof Error ? e.message : 'Check the formula.' }
  }
}
export function StudyAlerts({
  controls: c,
  source,
  symbol,
  onChart,
}: {
  controls: StudyControl
  source: Source
  symbol: string
  onChart: (s: string, interval: Interval) => void
}) {
  const { formulas } = useFormulas(source)
  const [code, edit] = useState(templates[0].code)
  const [index, pick] = useState(0)
  const [interval, change] = useState<Interval>('5m')
  const [direction, choose] = useState<StudyDirection>('above')
  const [threshold, enter] = useState(templates[0].threshold)
  const [repeat, again] = useState(false)
  const [duration, expire] = useState(0)
  const [note, notify] = useState('')
  const [warning, warn] = useState('')
  const { titles, calls, error } = choices(code, interval)
  const call = calls[index - titles.length]
  const requested = call?.sound !== 'NoSound' ? call?.sound : undefined
  const activeSound = c.rules.find((r) => r.sound && r.sound !== 'NoSound')?.sound
  const items = [...formulas, ...templates]
  const valid =
    !!call ||
    (/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(threshold.trim()) && Math.abs(Number(threshold)) <= 1e15)
  return (
    <section className="sa-desk" aria-label="Study alert desk">
      <form
        className="fl-panel"
        onChange={() => {
          notify('')
          warn('')
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (error || !valid) return
          const problem = c.add({
            symbol,
            code,
            index: call ? index - titles.length : index,
            scripted: !!call,
            threshold: call ? 0 : Number(threshold),
            direction: call ? 'above' : direction,
            interval,
            duration,
            repeat: call ? call.frequency === 'Bar' : repeat,
          })
          warn(problem)
          if (!problem) notify('Monitoring ' + symbol + '. The first value sets the baseline.')
        }}
      >
        <h2>
          <BellRing size={16} /> {symbol} · Study alert
        </h2>
        <label>
          Study
          <select
            aria-label="Alert study"
            value={items.find((f) => f.code === code)?.id ?? ''}
            onChange={(e) => {
              const f = items.find((f) => f.id === e.target.value)
              if (!f) return
              edit(f.code)
              pick(0)
              enter('threshold' in f ? f.threshold : '0')
            }}
          >
            <option disabled value="">
              Custom formula
            </option>
            {items.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <textarea
          spellCheck={false}
          aria-label="Alert formula"
          maxLength={maxLength}
          value={code}
          autoCapitalize="none"
          autoCorrect="off"
          onChange={(e) => {
            edit(e.target.value)
            pick(0)
          }}
        />
        <div className="fl-row">
          <label>
            {calls.length ? 'Alert or plot' : 'Plot'}
            <select aria-label="Alert plot" value={index} onChange={(e) => pick(+e.target.value)}>
              {titles.map((t, i) => (
                <option key={t} value={i}>
                  {t}
                </option>
              ))}
              {calls.map((item, i) => (
                <option key={'call-' + i} value={titles.length + i}>
                  Alert {i + 1} · {item.text}
                </option>
              ))}
            </select>
          </label>
          <label>
            Interval
            <select
              aria-label="Study alert interval"
              value={interval}
              onChange={(e) => change(e.target.value as Interval)}
            >
              {intervals.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        {call ? (
          <div className="sa-condition">
            <b>
              Alert {index + 1 - titles.length} · {call.text}
            </b>
            <p>
              {call.frequency === 'Once' ? 'Once on the next matching bar' : 'Once per matching bar'} ·{' '}
              {requested || 'Silent'}
            </p>
          </div>
        ) : (
          <div className="fl-row">
            <label>
              Crossing
              <select
                aria-label="Study crossing"
                value={direction}
                onChange={(e) => choose(e.target.value as StudyDirection)}
              >
                <option value="above">Above</option>
                <option value="below">Below</option>
                <option value="either">Either way</option>
              </select>
            </label>
            <label>
              Threshold
              <input
                aria-label="Study threshold"
                type="text"
                autoComplete="off"
                maxLength={24}
                value={threshold}
                onChange={(e) => enter(e.target.value)}
              />
            </label>
          </div>
        )}
        <label>
          Duration
          <select
            aria-label="Study alert duration"
            value={duration}
            onChange={(e) => expire(+e.target.value)}
          >
            <option value={0}>Until this desk closes</option>
            <option value={15}>15 minutes</option>
            <option value={60}>1 hour</option>
            <option value={240}>4 hours</option>
            <option value={1440}>24 hours</option>
          </select>
        </label>
        {!call && (
          <label className="sa-repeat">
            <input type="checkbox" checked={repeat} onChange={(e) => again(e.target.checked)} />
            Repeat on new crossings
          </label>
        )}
        {calls.length > 0 && (
          <p>Only the selected condition is monitored. Create a separate rule for each alert.</p>
        )}
        {(requested || activeSound || c.audio.state !== 'Off') && (
          <div className="sa-condition">
            {c.audio.state === 'On' || c.audio.state === 'Starting' ? (
              <button type="button" onClick={c.audio.disable}>
                {c.audio.state === 'On' ? 'Mute study sounds' : 'Cancel audio'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void c.audio.enable(requested ?? activeSound ?? 'Ding')}
              >
                Test &amp; enable study sounds
              </button>
            )}
            <p role="status">
              {c.audio.state === 'Unavailable'
                ? 'Audio unavailable. Visual alerts still work.'
                : 'Study sounds · ' + c.audio.state + ' · This desk only'}
            </p>
          </div>
        )}
        <button className="fl-primary" disabled={!!error || !valid || c.rules.length >= maxRules}>
          Create study alert
        </button>
        {(error || warning || !valid) && (
          <div role="alert">{error || warning || 'Enter a numeric threshold.'}</div>
        )}
        {note && <div role="status">{note}</div>}
        <p>
          {source === 'demo'
            ? 'Demo bars are frozen. The baseline is visible. Alerts require a new completed bar.'
            : 'Checks completed regular-hours bars about every 30 seconds intraday, 90 seconds for daily and weekly studies, or two minutes when closed.'}
        </p>
        <p>
          Alerts run only in this visible desk, across its tabs. Reopening or reloading clears them.
          After a pause, the next complete reading sets a new baseline. Save a formula in Strategy Lab to
          reuse it.
        </p>
      </form>
      <div className="sa-feed fl-panel">
        <h2>My alerts · {c.rules.filter(enabled).length} active</h2>
        <p>
          Up to {maxRules} rules across {maxFeeds} symbol and interval combinations. Use the symbol
          selector or a watchlist to change the ticker for a new rule.
        </p>
        {!c.rules.length && (
          <p>
            Set a condition to see its most recent value here. Alerts use a copy of the formula from when
            you created them.
          </p>
        )}
        {c.rules.map((r) => (
          <article key={r.id}>
            <div className="fl-row">
              <button type="button" className="sa-ticker" onClick={() => onChart(r.symbol, r.interval)}>
                {r.symbol}
              </button>
              <b>
                {r.title} · {r.interval}
              </b>
              <strong>{r.status}</strong>
            </div>
            <div className="fl-row">
              {r.scripted ? (
                (r.repeat ? 'Every matching bar' : 'Once') +
                ' · ' +
                (r.sound === 'NoSound' ? 'Silent' : r.sound)
              ) : (
                <>
                  Cross {r.direction === 'either' ? 'either way at' : r.direction} {r.threshold} ·{' '}
                  {r.repeat ? 'Repeat' : 'Once'}
                </>
              )}
              {r.expires !== null && <span>Expires {timestamp(r.expires / 1000)}</span>}
            </div>
            {r.last && (
              <p>
                Last {r.scripted ? (r.last.value ? 'true' : 'false') : unitPrice(r.last.value)} ·{' '}
                {formatTime(r.last.time, isIntraday(r.interval))}
              </p>
            )}
            <details>
              <summary>View formula</summary>
              <pre>{r.code}</pre>
            </details>
            <div className="fl-row">
              <button type="button" onClick={() => c.toggle(r.id)}>
                {enabled(r) ? 'Pause' : 'Rearm'}
              </button>
              <button type="button" onClick={() => c.remove(r.id)}>
                Remove rule
              </button>
            </div>
          </article>
        ))}
        <h2>Recent study alerts</h2>
        {c.events.length > 0 ? (
          <button type="button" onClick={c.clear}>
            Clear history
          </button>
        ) : (
          <p>No crossings or script alerts recorded in this session.</p>
        )}
        {c.events.map((e) => (
          <article key={e.key}>
            <b>
              {e.symbol} · {e.title}{' '}
              {e.side === 'condition' ? (
                '· True'
              ) : (
                <>
                  {' '}
                  {unitPrice(e.value)} · {e.side} {e.threshold}
                </>
              )}
            </b>
            <p>
              {e.interval} · {formatTime(e.time, isIntraday(e.interval))}
            </p>
          </article>
        ))}
      </div>
    </section>
  )
}
