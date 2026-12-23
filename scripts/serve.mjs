import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const port = Number(process.env.ORBIT_PORT ?? 4966)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port')
const host = '127.0.0.1:' + port
const origin = 'http://' + host
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}
const server = createServer(async (req, res) => {
  const reject = (code) => {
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
  if (req.method !== 'GET' && req.method !== 'HEAD') return reject(405)
  const path = req.url?.split('?')[0]
  const file = path === '/' || path === '/demo' ? '/index.html' : path
  if (!file || !/^\/(?:index\.html|orbit\.svg|(?:assets|licenses)\/[A-Za-z0-9_.-]+)$/.test(file))
    return reject(404)
  const mime = types[extname(file)]
  if (!mime) return reject(404)
  try {
    const data = await readFile(new URL('../dist' + file, import.meta.url))
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': data.length })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    reject(404)
  }
})
await readFile(new URL('../dist/index.html', import.meta.url)).catch(() => {
  throw new Error('Run npm run build before npm start.')
})
server.listen(port, '127.0.0.1', () => console.log('Orbit simulator · ' + origin + '/demo'))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close())
