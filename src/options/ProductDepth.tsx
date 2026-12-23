import { marketName } from '../../shared/model.ts'
import { useState } from 'react'
import type { Source, Quote } from '../../shared/model.ts'
import { ProductDepthOptions } from './ProductDepthOptions.tsx'
import { ProductDepthFutures } from './ProductDepthFutures.tsx'
import '../tools/tools.css'
import './productDepth.css'

export interface ProductDepthProps {
  source: Source
  symbol: string
  quote: Quote | null
  asOf: number
  onOpenChain?: (symbol: string, date: string) => void
}
export function ProductDepth(props: ProductDepthProps) {
  const [futures, mode] = useState(false)
  return (
    <section className="tw pd-root" aria-label="Product Depth">
      <div className="tw-page">
        <header className="tw-actions">
          <strong>Product Depth</strong>
          <button aria-label="Options mode" aria-pressed={!futures} onClick={() => mode(false)}>
            Options
          </button>
          <button aria-label="Futures mode" aria-pressed={futures} onClick={() => mode(true)}>
            Futures
          </button>
          <span className="tw-badge">
            {futures
              ? 'Local import'
              : props.source === 'demo'
                ? 'Simulated data'
                : marketName(props.source) + ' snapshot'}
          </span>
        </header>
        {futures ? (
          <ProductDepthFutures />
        ) : (
          <ProductDepthOptions key={props.source + props.symbol} {...props} />
        )}
      </div>
    </section>
  )
}
