import { readFile } from 'node:fs/promises'
import { createOrbitServer } from './http.ts'
const port = Number(process.env.ORBIT_PORT ?? 4966)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port')
await readFile(new URL('../dist/index.html', import.meta.url)).catch(() => {
  throw new Error('Run npm run build before npm start.')
})
const server = createOrbitServer(!process.argv.includes('--demo'))
server.listen(port, '127.0.0.1', () => console.log('Orbit · http://127.0.0.1:' + port + '/demo'))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close())
