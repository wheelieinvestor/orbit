import type { Source } from '../../shared/model.ts'

export type LocalSource = Exclude<Source, 'demo'>
export const localEnabled =
  typeof document !== 'undefined' &&
  location.protocol === 'http:' &&
  location.hostname === '127.0.0.1' &&
  !!document.querySelector('meta[name="orbit-local"][content="1"]')

const messages = {
  credentials: 'The provider rejected these credentials. Check that the key is active and try again.',
  account: 'Public could not find an eligible brokerage account for this key.',
  expired: 'Your market data session ended. Reconnect to continue.',
  input: 'Check the fields and use your personal API credentials.',
  denied: 'Market data access was denied. Check the permissions on this key.',
  rate: 'Requests paused to respect the provider limit. Wait a minute before retrying.',
  invalid: 'Orbit could not verify the provider response. Please try again later.',
  timeout: 'The provider took too long to respond. Please try again.',
  unavailable: 'Market data is unavailable. Check the local server and your connection.',
  unsupported: 'This data is unavailable on the local connection.',
}
type Connection = { source: LocalSource; id: string }
let current: Connection | undefined
let ended: LocalSource | undefined
const listeners = new Set<() => void>()
export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function selected(): Source | 'ended' {
  return ended ? 'ended' : (current?.source ?? 'demo')
}
export const lastSource = () => ended
function publish() {
  for (const update of listeners) update()
}
function request(
  id: string,
  action: 'connect' | 'disconnect' | 'read',
  content: unknown,
  signal?: AbortSignal,
) {
  if (!localEnabled) throw Error(messages.unavailable)
  return fetch(location.origin + '/local/' + action, {
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    keepalive: action === 'disconnect',
    headers: { 'Content-Type': 'application/json', 'X-Orbit-Session': id },
    body: JSON.stringify(content),
    signal,
  })
}
function forget(id: string) {
  void request(id, 'disconnect', {}).catch(() => {})
}
export function disconnect() {
  const previous = current
  current = undefined
  ended = undefined
  if (previous) forget(previous.id)
  publish()
}
if (localEnabled)
  window.addEventListener('pagehide', () => {
    if (current) {
      ended = current.source
      forget(current.id)
      current = undefined
      publish()
    }
  })

async function responseData<T>(response: Response) {
  const value = await response.json().catch(() => null)
  if (!response.ok || !value || typeof value !== 'object') {
    const code = value?.error
    throw Error(
      typeof code === 'string' && Object.hasOwn(messages, code)
        ? messages[code as keyof typeof messages]
        : messages.unavailable,
    )
  }
  return value as T
}

export async function connect(
  source: LocalSource,
  secret: string,
  clientId: string,
  signal: AbortSignal,
) {
  if (!localEnabled || current) throw Error(messages.unavailable)
  const id = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  const fields = source === 'public' ? { source, secret } : { source, secret, clientId }
  const timeout = AbortSignal.timeout(35_000)
  const response = await request(id, 'connect', fields, AbortSignal.any([signal, timeout])).catch(() => {
    forget(id)
    throw Error(timeout.aborted ? messages.timeout : messages.unavailable)
  })
  const confirmed = await responseData<{ source: Source }>(response)
  if (signal.aborted || confirmed.source !== source || current) {
    forget(id)
    throw Error(messages.invalid)
  }
  current = { source, id }
  ended = undefined
  publish()
}

export async function readLocal<T>(path: string, signal: AbortSignal) {
  const connection = current
  if (!connection) throw Error(messages.expired)
  const [name, search] = path.split('?')
  if (
    !['quotes', 'bars', 'expirations', 'chain', 'close'].includes(name) ||
    new URLSearchParams(search).get('source') !== connection.source
  )
    throw Error(messages.unsupported)
  const response = await request(connection.id, 'read', { path }, signal).catch(() => {
    signal.throwIfAborted()
    throw Error(messages.unavailable)
  })
  if (connection !== current) throw Error(messages.expired)
  if (response.status === 401) {
    ended = connection.source
    current = undefined
    publish()
    throw Error(messages.expired)
  }
  const value = await responseData<T & { source: Source; at: number; data: unknown }>(response)
  signal.throwIfAborted()
  if (
    current !== connection ||
    value.source !== connection.source ||
    !Number.isFinite(value.at) ||
    value.data == null
  )
    throw Error(messages.invalid)
  return value
}
