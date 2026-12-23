import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LockKeyhole, Radio } from 'lucide-react'
import { marketName } from '../../shared/model.ts'
import { connect, type LocalSource } from '../lib/localMarkets.ts'
import { Dialog } from './Core.tsx'
import './marketConnection.css'

export function MarketConnection({
  provider,
  close,
  reconnect = false,
  choose,
}: {
  choose?: (source: LocalSource) => void
  provider: LocalSource
  close: () => void
  reconnect?: boolean
}) {
  const name = marketName(provider)
  const aries = provider === 'aries'
  const id = useRef<HTMLInputElement>(null)
  const key = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function cancel() {
    pending.current?.abort()
    close()
  }
  useEffect(() => {
    const field = key.current
    const client = id.current
    function clear() {
      pending.current?.abort()
      if (field) field.value = ''
      if (client) client.value = ''
    }
    window.addEventListener('pagehide', clear)
    return () => {
      clear()
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !key.current) return
    const secret = key.current.value.trim()
    const clientId = id.current?.value.trim() ?? ''
    if (aries && !clientId.startsWith('ARI-PERSONAL-TK.')) {
      setError(
        'Use your personal client ID from Generate Key. Partner and MCP keys use a different sign-in.',
      )
      id.current?.focus()
      return
    }
    if (!secret || /\s/.test(secret)) {
      setError('Paste the full secret with no spaces or line breaks.')
      key.current.focus()
      return
    }
    setBusy(true)
    setError('')
    const controller = new AbortController()
    pending.current = controller
    key.current.value = ''
    void connect(provider, secret, clientId, controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return
      pending.current = null
      setBusy(false)
      setError(err instanceof Error ? err.message : 'Could not connect. Try again.')
    })
  }
  return (
    <Dialog title={'Connect ' + name} close={cancel}>
      <form className="modal-body local-feed" autoComplete="off" onSubmit={submit}>
        {choose && (
          <div className="local-picker" role="group" aria-label="Market data provider">
            {(['public', 'aries'] as const).map((feed) => (
              <button
                key={feed}
                type="button"
                disabled={busy}
                aria-pressed={feed === provider}
                onClick={() => choose(feed)}
              >
                {marketName(feed)}
              </button>
            ))}
          </div>
        )}
        <div className="local-access">
          <Radio size={15} /> Market data <span>Paper orders only</span>
        </div>
        {reconnect && <p role="alert">This session ended. Reconnect or return to the demo.</p>}
        <p>
          Use {name} for quotes, charts and option chains.{' '}
          {aries ? (
            <>
              In Aries Client Center, open <b>API → Generate Key</b>. Select only market data and options
              permissions.{' '}
              <a
                href="https://www.aries.com/docs/api-reference/oauth2/client-credentials"
                target="_blank"
                rel="noreferrer"
              >
                Key guide ↗
              </a>
            </>
          ) : (
            <>
              In Public, open <b>Settings → API</b> and create a secret key.{' '}
              <a href="https://public.com/api" target="_blank" rel="noreferrer">
                Public API ↗
              </a>
            </>
          )}
        </p>
        {aries && (
          <label>
            Personal client ID
            <input
              ref={id}
              type="password"
              required
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              maxLength={520}
              placeholder="ARI-PERSONAL-TK.…"
              data-focus=""
              disabled={busy}
            />
          </label>
        )}
        <label>
          {aries ? 'Client secret' : 'Public API key'}
          <input
            ref={key}
            type="password"
            required
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            maxLength={4096}
            placeholder={
              busy ? 'Checking access…' : aries ? 'Paste your client secret' : 'Paste your secret key'
            }
            data-focus={aries ? undefined : ''}
            disabled={busy}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="local-privacy">
          <LockKeyhole size={15} />
          <p>
            Your local server keeps credentials in memory and sends them only to {name} over HTTPS.
            Disconnect or reload to end the session. Use a trusted computer and build.
          </p>
        </div>
        <div className="actions">
          <button type="button" className="subtle" onClick={cancel}>
            {reconnect ? 'Return to demo' : 'Cancel'}
          </button>
          <button className="action" type="submit" disabled={busy}>
            {busy ? 'Checking access…' : 'Connect ' + name}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
