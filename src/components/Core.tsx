import { useViewDocument } from './viewDocument.ts'
import {
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  useId,
  type ReactNode,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { X, Search, Check, ArrowUpRight, RefreshCw } from 'lucide-react'
import { names, isSymbol } from '../../shared/symbols.ts'
import { type Quote, type Bar } from '../../shared/model.ts'
import { percent, unitPrice, signed, tone, day, tradingDay } from '../lib/format.ts'
import { createPortal } from 'react-dom'

// Query the active document on each move. Detached windows have their own DOM
// constructors, and a settings panel can reveal, hide or disable controls.
function tabStops(panel: HTMLElement) {
  const view = panel.ownerDocument.defaultView
  return Array.from(
    panel.querySelectorAll<HTMLElement>(
      'button,input,select,textarea,a[href],summary,[tabindex],[contenteditable="true"]',
    ),
  ).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      el.getClientRects().length &&
      view?.getComputedStyle(el).visibility === 'visible',
  )
}

export function IconButton({
  label,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'icon-btn ' + className}
      {...props}
    >
      {children}
    </button>
  )
}
export function Menu({
  label,
  button,
  children,
  className = '',
  align = 'right',
  width = 210,
  disabled = false,
}: {
  label: string
  button: ReactNode
  children: (close: () => void) => ReactNode
  className?: string
  align?: 'right' | 'left'
  width?: number
  disabled?: boolean
}) {
  const owner = useViewDocument()
  const [entry, set] = useState<'first' | 'last' | null>(null)
  const open = entry !== null
  const target = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({})
  const id = useId()
  function close() {
    // Focus the stable trigger before the selected action opens a dialog.
    target.current?.focus({ preventScroll: true })
    set(null)
  }
  function move(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (!['Tab', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = tabStops(e.currentTarget)
    const i = items.indexOf(owner.activeElement as HTMLElement)
    if (e.key === 'Tab') {
      // The panel is portaled to the end of the document. Resume the tab
      // sequence at its trigger when leaving, including in a floating rail.
      if (e.shiftKey ? i <= 0 : i === items.length - 1) {
        if (e.shiftKey) e.preventDefault()
        close()
      }
      return
    }
    if (i < 0 || !items[i].matches('button')) return
    e.preventDefault()
    e.stopPropagation()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next].focus()
  }
  useLayoutEffect(() => {
    if (!open) return
    const view = owner.defaultView
    if (!view) return
    const place = () => {
      const { innerWidth, innerHeight } = view
      if (!target.current || !panel.current) return
      const rect = target.current.getBoundingClientRect()
      const w = Math.min(innerWidth - 16, width)
      const h = panel.current.scrollHeight
      const left = Math.max(
        8,
        Math.min(innerWidth - 8 - w, align === 'right' ? rect.right - w : rect.left),
      )
      const below = innerHeight - rect.bottom - 12,
        above = rect.top - 12
      const flip = below < h && above > below
      setStyle({
        left,
        width: w,
        top: flip ? undefined : rect.bottom + 5,
        bottom: flip ? innerHeight - rect.top + 5 : undefined,
        maxHeight: Math.max(60, flip ? above : below),
      })
    }
    function outside(e: Event) {
      if (!panel.current?.contains(e.target as Node) && !target.current?.contains(e.target as Node))
        set(null)
    }
    place()
    view.addEventListener('resize', place)
    view.addEventListener('scroll', place, true)
    owner.addEventListener('pointerdown', outside)
    owner.addEventListener('focusin', outside)
    return () => {
      view.removeEventListener('resize', place)
      view.removeEventListener('scroll', place, true)
      owner.removeEventListener('pointerdown', outside)
      owner.removeEventListener('focusin', outside)
    }
  }, [open, width, align, owner])
  useLayoutEffect(() => {
    if (!entry || !panel.current || !style.width || panel.current.contains(owner.activeElement)) return
    const items = tabStops(panel.current)
    const item = entry === 'last' ? items.at(-1) : items[0]
    ;(item ?? panel.current).focus({ preventScroll: true })
    if (entry === 'last') panel.current.scrollTop = panel.current.scrollHeight
  }, [entry, style.width, owner])
  return (
    <>
      <button
        type="button"
        ref={target}
        title={label}
        aria-label={label}
        aria-expanded={open}
        disabled={disabled}
        aria-controls={open ? id : undefined}
        className={className}
        onClick={() => set(open ? null : 'first')}
        onKeyDown={(e) => {
          if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey || e.ctrlKey || e.metaKey)
            return
          e.preventDefault()
          e.stopPropagation()
          set(e.key === 'ArrowUp' ? 'last' : 'first')
        }}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div
            className="flyout"
            role="group"
            aria-label={label}
            id={id}
            ref={panel}
            style={style}
            tabIndex={-1}
            onKeyDown={move}
          >
            {children(close)}
          </div>,
          owner.body,
        )}
    </>
  )
}
export function Item({
  current,
  children,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { current?: boolean }) {
  return (
    <button
      type="button"
      aria-current={current || undefined}
      {...p}
      className={'menu-row ' + (current ? 'chosen' : '')}
    >
      {children}
      {current && <Check size={15} />}
    </button>
  )
}
// WebKit can leave focus on the page after a button click. Give the modal
// a stable return target, including while its module is still loading.
export function dialogButton(
  show: () => void,
): Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-haspopup' | 'onClick'> {
  return {
    'aria-haspopup': 'dialog',
    onClick(event) {
      event.currentTarget.focus({ preventScroll: true })
      show()
    },
  }
}

export function Dialog({
  owner: explicitOwner,
  title,
  close,
  children,
  wide = false,
}: {
  owner?: Document
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const inherited = useViewDocument()
  const owner = explicitOwner ?? inherited
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const node = ref.current!
    const previous = owner.activeElement
    node.showModal()
    node.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => {
      node.close()
      if (previous && 'focus' in previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [owner])
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={id}
      onKeyDown={(e) => {
        // A native modal can be portaled from a chart. Its Escape belongs to
        // the dialog alone, even when replay or a full-screen pane is open.
        if (e.key === 'Escape') e.stopPropagation()
        if (
          e.key !== 'Tab' ||
          e.defaultPrevented ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          !e.currentTarget.contains(e.target as Node)
        )
          return
        const stops = tabStops(e.currentTarget)
        const first = stops[0],
          last = stops.at(-1)
        if (first && last && owner.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus()
        }
      }}
      onCancel={(e) => {
        e.stopPropagation()
        if (e.target !== ref.current) return
        e.preventDefault()
        close()
      }}
      className={'modal' + (wide ? ' wide' : '')}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2 id={id}>{title}</h2>
          <IconButton label="Close dialog" onClick={close}>
            <X size={17} />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>,
    owner.body,
  )
}
export function SymbolSearch({
  close,
  onSelect,
  quotes,
  initial = '',
  adding = false,
  choices = [],
}: {
  close: () => void
  onSelect: (symbol: string) => void
  quotes: Map<string, Quote>
  initial?: string
  adding?: boolean
  choices?: string[]
}) {
  const [text, setText] = useState(initial)
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const query = text.trim().toUpperCase()
  const symbols = Array.from(new Set([...choices, ...Object.keys(names)]))
  const results = [
    ...new Set([
      ...(isSymbol(query) ? [query] : []),
      ...symbols.filter((s) => s.startsWith(query)),
      ...symbols.filter((s) => names[s]?.toUpperCase().includes(query)),
    ]),
  ].slice(0, 9)
  const selected = results[index]
  const select = (symbol: string) => {
    if (isSymbol(symbol)) {
      onSelect(symbol)
      close()
    }
  }
  return (
    <Dialog title={adding ? 'Add to watchlist' : 'Find a symbol'} close={close}>
      <div className="lookup-search">
        <Search size={18} />
        <input
          aria-label="Search symbol or company"
          aria-describedby={id}
          data-focus
          autoCapitalize="characters"
          autoCorrect="off"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="Symbol or company name"
          maxLength={50}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.max(
                0,
                Math.min(results.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)),
              )
              setIndex(next)
              list.current?.querySelectorAll('button')[next]?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter') {
              // The dialog restores focus on close. Do not let Enter re-activate its opener.
              e.preventDefault()
              if (selected) select(selected)
            }
          }}
        />
        <kbd>↵</kbd>
      </div>
      <span id={id} className="selection-announcement" aria-live="polite" aria-atomic="true">
        {selected
          ? `${selected}, ${names[selected] || 'Look up ticker'}, ${index + 1} of ${results.length}. Use the arrow keys to choose and Enter to select.`
          : 'No local matches.'}
      </span>
      <div ref={list} className="lookup-results" role="group" aria-label="Symbol suggestions">
        {!results.length && (
          <div className="mini-note">No matching symbols. Try an equity, ETF or index ticker.</div>
        )}
        {results.map((s, i) => {
          const q = quotes.get(s),
            pct = percent(q)
          return (
            <button
              key={s}
              aria-current={i === index || undefined}
              className={i === index ? 'focused' : ''}
              onFocus={() => setIndex(i)}
              onPointerMove={() => setIndex(i)}
              onClick={() => select(s)}
            >
              <strong>{s}</strong>
              <span>{names[s] || 'Look up ticker'}</span>
              {q ? (
                <>
                  <b>{unitPrice(q.last)}</b>
                  <b className={tone(pct)}>{signed(pct, '%')}</b>
                </>
              ) : (
                <ArrowUpRight size={16} />
              )}
            </button>
          )
        })}
      </div>
    </Dialog>
  )
}
export function Sparkline({
  bars,
  width = 80,
  height = 26,
  positive = true,
  fill = true,
}: {
  bars: Bar[]
  width?: number
  height?: number
  positive?: boolean
  fill?: boolean
}) {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  if (bars.length < 2) return <span className="spark-empty" style={{ width }} />
  const values = bars.map((b) => b.close)
  const lo = Math.min(...values),
    hi = Math.max(...values)
  const path = values
    .map(
      (v, i) =>
        (i ? 'L' : 'M') +
        ((i / (values.length - 1)) * width).toFixed(2) +
        ' ' +
        (hi === lo ? height / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (height - 4)).toFixed(2),
    )
    .join(' ')
  return (
    <svg
      width={width}
      height={height}
      viewBox={'0 0 ' + width + ' ' + height}
      aria-hidden="true"
      preserveAspectRatio="none"
      className={'spark ' + (positive ? 'positive' : 'negative')}
    >
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity=".01" />
        </linearGradient>
      </defs>
      {fill && (
        <path
          d={path + ' L' + width + ' ' + height + ' L0 ' + height + ' Z'}
          fill={'url(#' + id + ')'}
        />
      )}
      <path
        d={path}
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
export function lastSession(data: Bar[] | undefined) {
  if (!data?.length) return []
  const key = tradingDay(data.at(-1)!.time)
  const result: Bar[] = []
  for (let i = data.length - 1; i >= 0 && tradingDay(data[i].time) === key; i--) result.push(data[i])
  return result.reverse()
}
export function ErrorPanel({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="error-panel">
      <span>{message}</span>
      {retry && (
        <button className="subtle" onClick={retry}>
          <RefreshCw size={13} />
          Retry
        </button>
      )}
    </div>
  )
}
function viewport() {
  return { width: innerWidth, height: innerHeight, short: innerWidth <= 1024 && innerHeight <= 510 }
}
export function useViewport() {
  const [size, set] = useState(viewport)
  useEffect(() => {
    const update = () => {
      const next = viewport()
      set((old) =>
        old.width === next.width && old.height === next.height && old.short === next.short ? old : next,
      )
    }
    addEventListener('resize', update)
    return () => removeEventListener('resize', update)
  }, [])
  return size
}
export function dataDay(bars: Bar[]) {
  return day(bars.at(-1)?.time)
}
