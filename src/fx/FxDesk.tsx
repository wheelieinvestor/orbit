import { ArrowDownToLine, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '../components/Core.tsx'
import { useGadgetWindow } from '../desktop/useGadgetWindow.tsx'
import { CurrencyMap } from './CurrencyMap.tsx'
import { Financing } from './Financing.tsx'
import { FxImport } from './FxImport.tsx'
import { useFx } from './session.ts'
import './fx.css'

export default function FxDesk({
  financing = false,
  compact = false,
}: {
  financing?: boolean
  compact?: boolean
}) {
  const title = financing ? 'Financing Rates' : 'FX Currency Map'
  const { state } = useFx()
  const data = financing ? state.rates : state.map
  const [files, show] = useState(false)
  const { popup, blocked, detach, place } = useGadgetWindow(
    title,
    financing ? 'USD' : state.quote,
    undefined,
    compact && !financing ? 'FX Currency Map · sidebar' : title,
  )
  return place(
    <section
      className={'fx-desk ' + (popup ? 'fx-window' : compact ? 'fx-mini' : 'fx-page')}
      aria-label={title + ' workspace'}
      data-files={files || data === null || undefined}
    >
      <header>
        <strong>{title}</strong>
        <span className="fx-origin">
          {data === undefined ? 'SIMULATION' : data === null ? 'OFFLINE' : 'LOCAL CSV'}
        </span>
        {data !== null && (
          <button type="button" aria-expanded={files} className="fx-toggle" onClick={() => show(!files)}>
            CSV files
          </button>
        )}
        <IconButton label={(popup ? 'Dock ' : 'Detach ') + title} onClick={popup ? popup.close : detach}>
          {popup ? <ArrowDownToLine size={14} /> : <ExternalLink size={14} />}
        </IconButton>
      </header>
      {blocked && <p role="alert">Window blocked. The controls remain available here.</p>}
      <FxImport key={title} kind={financing ? 'rates' : 'map'} />
      {financing ? <Financing /> : <CurrencyMap />}
    </section>,
  )
}
