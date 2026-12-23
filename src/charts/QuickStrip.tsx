import type { ReactNode } from 'react'
import { EyeOff } from 'lucide-react'
import type { Controls } from './ChartControls.tsx'
import { MAX_DRAWINGS, minimumBars } from './settings.ts'
import { isIntraday } from './studies.ts'
import { toolActions, type QuickTool } from './toolActions.ts'
import './personalize.css'

export function QuickStrip({ controls: p, edit }: { controls: Controls; edit: ReactNode }) {
  const { prefs, change } = p
  const hasVolume = p.bars.some((v) => v.volume !== null && v.volume > 0)
  function action(id: QuickTool): { run: () => void; active?: boolean; disabled?: boolean } {
    const scale = (value: 'log' | 'percent') => ({
      run: () =>
        change({
          appearance: {
            ...prefs.appearance,
            scale: prefs.appearance.scale === value ? 'linear' : value,
          },
        }),
      active: prefs.appearance.scale === value,
    })
    switch (id) {
      case 'fit':
        return { run: p.onFit }
      case 'recent':
        return { run: p.onReset }
      case 'zoomIn':
        return { run: () => p.onZoom(0.75) }
      case 'zoomOut':
        return { run: () => p.onZoom(1.35) }
      case 'percent':
        return scale('percent')
      case 'log':
        return scale('log')
      case 'line':
      case 'candles':
      case 'heikin':
      case 'candleTrend':
        return { run: () => change({ style: id }), active: prefs.style === id }
      case 'sma':
      case 'ema':
      case 'vwap':
      case 'macd':
      case 'volume':
      case 'profile': {
        const disabled =
          (id === 'vwap' && (!isIntraday(p.interval) || !hasVolume)) ||
          ((id === 'volume' || id === 'profile') && !hasVolume)
        return { run: () => change({ [id]: !prefs[id] }), active: !disabled && prefs[id], disabled }
      }
      default:
        return {
          run: () => p.onDraw(id),
          disabled:
            p.replaying ||
            p.drawings.length >= MAX_DRAWINGS ||
            (id === 'avwap' && !hasVolume) ||
            p.bars.length < minimumBars(id),
        }
    }
  }
  return (
    <div className="ct-quick-strip" role="group" aria-label="My Tools toolbar">
      {edit}
      {prefs.tools?.map((id) => {
        const v = action(id)
        return (
          <button
            key={id}
            type="button"
            aria-label={'Quick ' + toolActions[id]}
            disabled={!p.bars.length || v.disabled}
            onClick={v.run}
            aria-pressed={v.active}
          >
            {toolActions[id]}
          </button>
        )
      })}
      <button
        type="button"
        title="Hide toolbar"
        aria-label="Hide toolbar"
        onClick={() => change({ tools: undefined })}
      >
        <EyeOff size={14} />
      </button>
    </div>
  )
}
