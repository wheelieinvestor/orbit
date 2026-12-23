import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

import { localMarkets } from './local/server.ts'
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}
export function createOrbitServer(enabled: boolean, send: typeof fetch = fetch) {
  let markets: ReturnType<typeof localMarkets> | undefined
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort
    const origin = 'http://' + host
    const reject = (code: number) => {
      res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Unavailable')
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
      return reject(403)
    if (enabled && req.url?.startsWith('/local/')) {
      markets ??= localMarkets(origin, send)
      return markets.handle(req, res)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return reject(405)
    const path = req.url?.split('?')[0]
    const file = path === '/' || path === '/demo' ? '/index.html' : path
    if (!file || !/^\/(?:index\.html|orbit\.svg|(?:assets|licenses)\/[A-Za-z0-9_.-]+)$/.test(file))
      return reject(404)
    const mime = types[extname(file)]
    if (!mime) return reject(404)
    try {
      let data = await readFile(new URL('../dist' + file, import.meta.url))
      if (enabled && file === '/index.html')
        data = Buffer.from(
          data.toString().replace('<head>', '<head><meta name="orbit-local" content="1">'),
        )
      res.writeHead(200, { 'Content-Type': mime, 'Content-Length': data.length })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch {
      reject(404)
    }
  })

  server.requestTimeout = 15000
  server.headersTimeout = 10000
  server.on('close', () => markets?.close())
  return server
}
