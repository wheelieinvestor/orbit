import { useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronRight, Settings2, RotateCcw } from 'lucide-react'
import {
  axisKeys,
  colorInput,
  colorLabels,
  defaultAppearance,
  displayKeys,
  displayColors,
  maxExpansion,
  maxMargin,
  readAppearance,
  slots,
  timeKeys,
  validDisplayNumber,
  visibilityLabels,
  type Appearance,
} from './appearance.ts'
import { validBounds, type PriceBounds } from './chartModes.ts'
import type { Settings } from './settings.ts'
import { axisOptions, type AxisId } from './studyAxis.ts'
import { StudyAxisPicker } from './StudyAxisPicker.tsx'
import './appearance.css'

interface Props {
  settings: Settings
  value: Appearance
  classic?: boolean
  bounds: PriceBounds | null
  apply: (settings: Appearance, bounds: PriceBounds | null, leftStudy?: AxisId) => void
  close: () => void
  children: ReactNode
}
export function StyleOptions({ children, settings, value, classic, apply, close, bounds }: Props) {
  const [draft, edit] = useState<Appearance | null>(null)
  const [study, pick] = useState(settings.leftStudy)
  const [expansion, space] = useState(String(value.expansion))
  const [upper, top] = useState(String(value.upperMargin ?? ''))
  const [lower, bottom] = useState(String(value.lowerMargin ?? ''))
  const [fixed, lock] = useState(!!bounds)
  const [low, setLow] = useState(String(bounds?.from ?? ''))
  const [high, setHigh] = useState(String(bounds?.to ?? ''))
  const heading = useRef<HTMLDivElement>(null)
  const open = !!draft
  useLayoutEffect(() => {
    if (open) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.closest('.ct-chart-pop')?.scrollTo(0, 0)
    }
  }, [open])
  if (!draft)
    return (
      <>
        <button type="button" onClick={() => edit(value)}>
          <Settings2 size={15} />
          Appearance
          <ChevronRight size={14} />
        </button>
        {children}
      </>
    )
  const patch = (change: Partial<Appearance>) => edit({ ...draft, ...change })
  const colors = displayColors(classic, draft)
  const valid = (v: string, max: number) => /^\d{1,4}$/.test(v) && validDisplayNumber(Number(v), max)
  const range = { from: Number(low), to: Number(high) }
  const disabledFit = fixed && draft.scale === 'linear'
  const validRange = !fixed || (low.trim() !== '' && high.trim() !== '' && validBounds(range))
  const ok =
    validRange &&
    valid(expansion, maxExpansion) &&
    (!upper || valid(upper, maxMargin)) &&
    (!lower || valid(lower, maxMargin))
  return (
    <div className="ct-display">
      <div ref={heading} tabIndex={-1} className="ct-chart-title">
        Chart appearance
      </div>
      <div
        className="ct-display-sample"
        aria-hidden="true"
        data-wicks={draft.wicks}
        style={{ backgroundColor: colors.background }}
      >
        {draft.horizontalGrid && <i style={{ background: colors.grid }} />}
        {draft.verticalGrid && <i className="ct-sample-vertical" style={{ background: colors.grid }} />}
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const up = [0, 1, 4, 5, 7].includes(i)
          const tint = up ? colors.up : colors.down
          return (
            <div key={i}>
              <b
                style={{
                  color: tint,
                  background: up && draft.hollow ? 'transparent' : tint,
                  borderColor: tint,
                  top: [18, 12, 12, 18, 18, 10, 10, 7][i],
                }}
              />
              <span
                style={{
                  background: draft.matchVolume ? tint : up ? colors.volumeUp : colors.volumeDown,
                  height: [8, 11, 7, 10, 7, 14, 6, 9][i],
                }}
              />
            </div>
          )
        })}
      </div>
      <div className="ct-display-colors">
        {slots.map((slot) => (
          <label key={slot}>
            <input
              type="color"
              value={colorInput(colors[slot])}
              aria-label={colorLabels[slot] + ' color'}
              disabled={draft.matchVolume && (slot === 'volumeUp' || slot === 'volumeDown')}
              onChange={(e) => patch({ colors: { ...draft.colors, [slot]: e.target.value } })}
            />
            {colorLabels[slot]}
          </label>
        ))}
      </div>
      <div className="ct-display-choices">
        <label>
          Background
          <select
            value={draft.background}
            onChange={(e) => patch({ background: e.target.value as Appearance['background'] })}
          >
            <option value="theme">Theme</option>
            <option value="black">Black</option>
            <option value="navy">Navy</option>
            <option value="charcoal">Charcoal</option>
          </select>
        </label>
        <label>
          Line / area width
          <select
            value={draft.lineWidth}
            onChange={(e) => patch({ lineWidth: Number(e.target.value) as Appearance['lineWidth'] })}
          >
            {[1, 2, 3, 4].map((width) => (
              <option value={width} key={width}>
                {width} px
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ct-chart-title">Price axis</div>
      <div className="ct-display-choices">
        <label>
          Price scale
          <select
            value={draft.scale}
            onChange={(e) => {
              patch({ scale: e.target.value as Appearance['scale'] })
              if (e.target.value !== 'linear') lock(false)
            }}
          >
            <option value="linear">Linear</option>
            <option value="log">Logarithmic</option>
            <option value="percent">Percentage</option>
          </select>
        </label>
        {draft.scale === 'linear' && (
          <>
            <label>
              Price range
              <select
                value={fixed ? 'manual' : 'auto'}
                onChange={(e) => lock(e.target.value === 'manual')}
              >
                <option value="auto">Automatic</option>
                <option value="manual">Manual</option>
              </select>
            </label>
            {fixed && (
              <>
                <label>
                  Minimum price
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={low}
                    onChange={(e) => setLow(e.target.value)}
                  />
                </label>
                <label>
                  Maximum price
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={high}
                    onChange={(e) => setHigh(e.target.value)}
                  />
                </label>
                <p className="ct-chart-fineprint">
                  Fix the price range for this chart until you switch symbols, time frames or replay.
                </p>
              </>
            )}
          </>
        )}
        {draft.scale === 'percent' && (
          <p className="ct-chart-fineprint">
            The first loaded close is 0%. Choose a different bar from Chart style. Studies retain their
            original values.
          </p>
        )}
        <label>
          High/low bubbles
          <select
            value={draft.bubbles}
            onChange={(e) => patch({ bubbles: e.target.value as Appearance['bubbles'] })}
          >
            <option value="off">Off</option>
            <option value="loaded">All loaded</option>
            <option value="visible">Visible bars</option>
          </select>
        </label>
        {draft.scale === 'percent' && draft.bubbles !== 'off' && (
          <label>
            High/low as %
            <input
              type="checkbox"
              checked={draft.percentBubbles}
              onChange={(e) => patch({ percentBubbles: e.target.checked })}
            />
          </label>
        )}
      </div>
      <div className="ct-display-toggles" role="group" aria-label="Price axis options">
        {axisKeys.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              disabled={disabledFit && k !== 'inverted'}
              checked={draft[k]}
              onChange={(e) => patch({ [k]: e.target.checked })}
            />
            {visibilityLabels[k]}
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            checked={!!draft.leftAxis}
            onChange={(e) => {
              const on = e.target.checked
              if (on && !study) pick(axisOptions(settings).find((item) => !item.hidden)?.id)
              patch({ leftAxis: on ? true : undefined })
            }}
          />
          Enable left axis
        </label>
      </div>
      {draft.leftAxis && (
        <StudyAxisPicker settings={settings} value={study} select={pick} priced={draft.priceAxis} />
      )}
      <p className="ct-chart-fineprint">
        {disabledFit
          ? 'A manual range overrides automatic fitting.'
          : 'Fit high/low uses all loaded bars. Other fit options include upper studies and enabled paper or alert lines.'}
      </p>
      <div className="ct-chart-title">Cursor and spacing</div>
      <div className="ct-display-choices">
        <label>
          Crosshair
          <select
            value={draft.crosshair}
            onChange={(e) => patch({ crosshair: e.target.value as Appearance['crosshair'] })}
          >
            <option value="free">Free</option>
            <option value="close">Snap to close</option>
            <option value="ohlc">Snap to OHLC</option>
            <option value="horizontal">Horizontal</option>
            <option value="vertical">Vertical</option>
            <option value="hidden">Hidden</option>
          </select>
        </label>
        <label>
          Expansion (bars)
          <input
            inputMode="numeric"
            maxLength={5}
            value={expansion}
            onChange={(e) => space(e.target.value)}
          />
        </label>
        <label>
          Top margin (%)
          <input
            inputMode="numeric"
            maxLength={2}
            placeholder="Auto"
            value={upper}
            onChange={(e) => top(e.target.value)}
          />
        </label>
        <label>
          Bottom margin (%)
          <input
            inputMode="numeric"
            maxLength={2}
            placeholder="Auto"
            value={lower}
            onChange={(e) => bottom(e.target.value)}
          />
        </label>
      </div>
      <p className="ct-chart-fineprint">
        Add 0–1,000 empty bars on the right. Margins are 0–30% or blank for automatic spacing. Volume
        reserves 20% below price.
      </p>
      <div className="ct-chart-title">Time axis guides</div>
      <div className="ct-display-toggles" role="group" aria-label="Time axis guides">
        {timeKeys.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={draft[k]}
              onChange={(e) => patch({ [k]: e.target.checked })}
            />
            {visibilityLabels[k]}
          </label>
        ))}
      </div>
      <p className="ct-chart-fineprint">
        Shading and session breaks use intraday bars. Red lines mark loaded third Fridays, independent of
        any contract’s expiration.
      </p>
      <div className="ct-chart-title">Chart details</div>
      <div className="ct-display-toggles">
        {displayKeys.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={draft[k]}
              onChange={(e) => patch({ [k]: e.target.checked })}
            />
            {visibilityLabels[k]}
          </label>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          edit(defaultAppearance)
          pick(undefined)
          lock(false)
          setLow('')
          setHigh('')
          space(String(defaultAppearance.expansion))
          top('')
          bottom('')
        }}
      >
        <RotateCcw size={13} />
        Reset appearance
      </button>
      {!ok && (
        <p className="ct-chart-fineprint" role="alert">
          {validRange
            ? 'Use 0–1,000 bars of expansion and 0–30% margins. Enter whole numbers.'
            : 'Enter a minimum of zero or more and a higher maximum below one trillion.'}
        </p>
      )}
      <div className="ct-display-actions">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button
          className="ct-display-save"
          type="button"
          disabled={!ok}
          onClick={() => {
            apply(
              readAppearance({
                ...draft,
                expansion: Number(expansion),
                upperMargin: upper ? Number(upper) : null,
                lowerMargin: lower ? Number(lower) : null,
              }),
              fixed ? range : null,
              study,
            )
            close()
          }}
        >
          Apply
        </button>
      </div>
    </div>
  )
}
