import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, SlidersHorizontal, Upload } from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import { styleNames, type Settings } from '../charts/settings.ts'
import { spanLabel } from '../charts/chartModes.ts'
import { trackLabel } from '../charts/studyLines.ts'
import { studies } from '../charts/indicators.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { record } from '../transfers/catalog.ts'
import { layouts } from '../lib/store.ts'
import { shapeNames } from './chartLayout.ts'
import { widgets } from './gridModel.ts'
import {
  applyDisplay,
  exportDisplay,
  gridWidgets,
  maxDisplayBytes,
  parseDisplay,
  type DisplayFile,
} from './displayFile.ts'
import { DisplayPresets } from './DisplayPresets.tsx'
import './displayFiles.css'

function studyNames(p: Settings) {
  return (
    [
      p.sma && 'SMA ' + p.smaPeriod,
      p.ema && 'EMA ' + p.emaPeriod,
      p.vwap && 'VWAP',
      p.macd && 'MACD',
      p.volume && 'Volume',
      p.profile && 'Volume profile',
      ...(p.tracks ?? []).filter((t) => !t.hidden).map(trackLabel),
      ...p.indicators.filter((i) => !i.hidden).map((i) => studies[i.id].name),
    ]
      .filter(Boolean)
      .join(' · ') || 'No studies'
  )
}
export function Review({ file }: { file: DisplayFile }) {
  const { desk } = file
  const { docks } = desk
  const orientation = file.layouts[layouts.indexOf(desk.layout)].orientation
  return (
    <>
      <dl>
        <dt>Charts</dt>
        <dd>
          {file.flexible
            ? 'Flexible Grid · ' + gridWidgets(file.flexible).length + ' cells'
            : desk.layout + ' · ' + shapeNames[orientation]}
        </dd>
        <dt>Theme</dt>
        <dd>
          {desk.classic ? 'Classic' : 'Modern'} · {desk.dense ? 'Compact' : 'Standard'} rows
        </dd>
        <dt>Text size</dt>
        <dd>Quotes and tables · {file.quoteText}</dd>
        <dt>Sidebar</dt>
        <dd>{desk.sidebar ? docks.watchSide + ' · ' + desk.sideWidth + ' px' : 'Hidden'}</dd>
        <dt>Ticket</dt>
        <dd>
          {desk.ticket
            ? (desk.ladder ? 'Ladder' : 'Order entry') +
              ' · ' +
              (docks.ticketWidth ? docks.ticketWidth + ' px' : 'Auto width')
            : 'Hidden'}
        </dd>
        <dt>Toolbar</dt>
        <dd>
          {docks.density} · Ribbon {docks.ribbon}
        </dd>
      </dl>
      {file.flexible && (
        <p>
          Grid widgets ·{' '}
          {gridWidgets(file.flexible)
            .map((k) => widgets[k])
            .join(' · ')}
        </p>
      )}
      <details className="df-panes">
        <summary>Review all four chart slots</summary>
        {file.panes.map(({ settings: s, interval, session }, i) => (
          <div key={i}>
            <strong>
              {i + 1} ·{' '}
              {s.bucket?.base === interval ? s.bucket.minutes + 'm from ' + interval : interval} ·{' '}
              {session} · {styleNames[s.style]}
              {s.span ? ' · ' + spanLabel(s.span) : ''}
            </strong>
            <span>
              {s.appearance.scale} scale · Price axis {s.appearance.priceAxis ? 'on' : 'off'} · Time axis{' '}
              {s.appearance.timeAxis ? 'on' : 'off'}
            </span>
            <span>{studyNames(s)}</span>
          </div>
        ))}
      </details>
      <p>
        Applying replaces display preferences for all fixed layouts
        {file.flexible ? ' and the current Flexible Grid' : ''}. Your symbols, watchlists and fixed chart
        links stay on this desk.
      </p>
      {file.flexible && (
        <p>
          Matching grid cells keep their local links in reading order. New cells follow this desk’s
          active group.
        </p>
      )}
    </>
  )
}

type Props = { source: Source; onApplied: () => void }
export function DisplayFiles(props: Props) {
  return (
    <>
      <DisplayPresets {...props} Review={Review} />
      <FileTransfer {...props} />
    </>
  )
}
function FileTransfer({ source, onApplied }: Props) {
  const [preview, show] = useState<DisplayFile | null>(null)
  const [error, fail] = useState('')
  const [status, notify] = useState('')
  const [reading, load] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const review = useRef<HTMLHeadingElement>(null)
  const request = useRef(0)
  useEffect(() => {
    if (preview) {
      review.current?.focus({ preventScroll: true })
      review.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [preview])
  function clear() {
    request.current++
    show(null)
    load(false)
    notify('')
    fail('')
  }
  async function read(file: File) {
    clear()
    const id = request.current
    if (!file.size || file.size > maxDisplayBytes)
      return fail('Choose an Orbit chart settings file up to 64 KB.')
    load(true)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (id === request.current) show(parseDisplay(text))
    } catch {
      if (id === request.current) fail('Invalid chart settings file. Nothing was applied.')
    } finally {
      if (id === request.current) load(false)
    }
  }
  function download() {
    clear()
    try {
      const text = exportDisplay(source)
      const blob = new Blob([text], { type: 'application/json' })
      if (blob.size > maxDisplayBytes) throw new Error()
      const url = URL.createObjectURL(blob)
      const button = document.createElement('a')
      button.href = url
      button.download = 'orbit-chart-settings.json'
      window.setTimeout(() => URL.revokeObjectURL(url), 3000)
      button.click()
      record(source, 'Exported', text)
      notify('Chart settings file prepared.')
    } catch {
      fail('Unable to prepare the chart settings file.')
    }
  }
  function apply() {
    if (!preview) return
    try {
      applyDisplay(preview, source)
      record(source, 'Imported', { kind: 'Chart settings', data: preview })
    } catch {
      fail('Unable to apply settings. Check available storage and try again.')
      return
    }
    clear()
    notify('Chart settings applied.')
    onApplied()
  }
  return (
    <details
      name="orbit-display-tools"
      className="df-transfer"
      onToggle={(e) => {
        if (!e.currentTarget.open) clear()
      }}
    >
      <summary>
        <SlidersHorizontal size={14} /> Chart settings file <ChevronDown size={14} />
      </summary>
      <div className="df-body">
        <p>
          Move chart styles, axes, built-in studies, layout, text and panel sizes. The file excludes
          tickers, watchlists, notes, drawings, scripts and account details.
        </p>
        {ephemeral && <p>Connected settings clear on reload. Download a copy to keep them.</p>}
        <div className="df-buttons">
          <button type="button" className="subtle" disabled={reading || !!preview} onClick={download}>
            <Download size={14} />
            Download settings
          </button>
          <button
            type="button"
            className="subtle"
            disabled={reading}
            ref={trigger}
            onClick={() => input.current?.click()}
          >
            <Upload size={14} />
            {reading ? 'Reading…' : 'Import settings'}
          </button>
          <input
            ref={input}
            type="file"
            hidden
            accept=".json,application/json"
            aria-label="Chart settings JSON file"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void read(file)
            }}
          />
        </div>
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        {preview && (
          <section className="df-preview" aria-label="Chart settings preview">
            <h3 tabIndex={-1} ref={review}>
              Review chart settings
            </h3>
            <Review file={preview} />
            <div className="df-buttons">
              <button
                type="button"
                className="subtle"
                onClick={() => {
                  clear()
                  trigger.current?.focus()
                }}
              >
                Cancel settings
              </button>
              <button type="button" className="action" onClick={apply}>
                Apply settings
              </button>
            </div>
          </section>
        )}
      </div>
    </details>
  )
}
