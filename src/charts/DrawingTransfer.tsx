import { useRef, useState } from 'react'
import { isSymbol } from '../../shared/symbols.ts'
import { parseDrawingFile, exportDrawingFile, maxDrawingBytes } from './drawingFile.ts'
import { maxDrawingSets } from './drawingSets.ts'
import { drawNames, type Drawing } from './settings.ts'
import type { DrawingBook } from './useDrawings.ts'

export function DrawingTransfer({ book, symbol }: { book: DrawingBook; symbol: string }) {
  const [text, include] = useState(false)
  const [preview, show] = useState<Drawing[]>()
  const [name, rename] = useState('')
  const [error, fail] = useState('')
  const request = useRef(0)
  if (!isSymbol(symbol)) return null
  function clear() {
    request.current++
    show(undefined)
    rename('')
    fail('')
  }
  async function read(file: File) {
    clear()
    const id = request.current
    try {
      if (!file.size || file.size > maxDrawingBytes) throw new Error()
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (id === request.current) show(parseDrawingFile(content, symbol))
    } catch {
      if (id === request.current)
        fail('Choose an Orbit drawing file for ' + symbol + ' up to 96 KB. Nothing was applied.')
    }
  }
  function download(owner: Document) {
    clear()
    try {
      const payload = exportDrawingFile(symbol, book.marks, text)
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
      const a = owner.createElement('a')
      a.href = url
      a.download = 'orbit-drawings.json'
      window.setTimeout(() => URL.revokeObjectURL(url), 3000)
      a.click()
    } catch {
      fail('Unable to prepare this drawing file.')
    }
  }
  function apply() {
    if (!preview) return
    if (!book.save(name, 'import', preview)) return fail('Choose a unique set name other than Default.')
    clear()
  }
  return (
    <details
      className="ct-drawing-file"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          clear()
          include(false)
        }
      }}
    >
      <summary>Drawing file</summary>
      <p className="ct-chart-fineprint">
        Files contain {symbol}, drawing prices, times and styles, including hidden drawings. Review
        before sharing. Alerts stay on this device.
      </p>
      <label className="ct-checkbox">
        <input type="checkbox" checked={text} onChange={(e) => include(e.target.checked)} />
        Include labels and text notes
      </label>
      <button
        type="button"
        disabled={!book.marks.some((m) => text || m.type !== 'note')}
        onClick={(e) => download(e.currentTarget.ownerDocument)}
      >
        Download drawings
      </button>
      <input
        aria-label="Drawing JSON file"
        type="file"
        accept=".json,application/json"
        onChange={(e) => {
          const input = e.target,
            file = input.files?.[0]
          input.value = ''
          if (file) void read(file)
        }}
      />
      {error && (
        <p role="alert" className="ct-kit-error">
          {error}
        </p>
      )}
      {preview && (
        <section aria-label="Review drawing file">
          <div className="ct-chart-title">
            {symbol} · {preview.length} drawings
          </div>
          <p className="ct-chart-fineprint">
            {[...new Set(preview.map((item) => drawNames[item.type]))].join(' · ')}
          </p>
          <p className="ct-chart-fineprint">
            {preview.filter(({ hidden }) => hidden).length} hidden ·{' '}
            {preview.filter(({ label }) => label).length} with text. Import creates a new set. Missing
            anchor bars keep drawings off chart.
          </p>
          <label className="ct-kit-row">
            New set
            <input
              maxLength={32}
              autoComplete="off"
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          {book.sets.length >= maxDrawingSets && <p className="ct-kit-error">Drawing sets full.</p>}
          <div className="ct-kit-row ct-split">
            <button type="button" onClick={clear}>
              Cancel import
            </button>
            <button
              type="button"
              className="ct-primary"
              disabled={!name.trim() || book.sets.length >= maxDrawingSets}
              onClick={apply}
            >
              Import as new set
            </button>
          </div>
        </section>
      )}
    </details>
  )
}
