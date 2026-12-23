import { expect, it } from 'vitest'
import { CloseQueue } from '../src/lib/closeQueue.ts'

it('promotes the selected close ahead of a scan and drops aborted work before a data read', async () => {
  const queue = new CloseQueue(1)
  const log: string[] = []
  const abort = new AbortController()
  const { signal } = new AbortController()
  let finish!: () => void
  const block = queue.run(
    'SPY',
    signal,
    () =>
      new Promise<void>((r) => {
        finish = r
      }),
  )
  const job = (symbol: string, s = signal) =>
    queue.run(symbol, s, async () => {
      log.push(symbol)
      return symbol
    })
  const second = job('IWM')
  const unwanted = job('ZZZ', abort.signal)
  const selected = job('QQQ')
  queue.prioritize('QQQ')
  abort.abort()
  await expect(unwanted).rejects.toMatchObject({ name: 'AbortError' })
  expect(log).toEqual([])
  finish()
  await Promise.all([block, second, selected])
  expect(log).toEqual(['QQQ', 'IWM'])
})
it('continues after a failed read and never admits above the configured bound', async () => {
  const queue = new CloseQueue(3)
  let outstanding = 0,
    peak = 0
  const jobs = Array.from({ length: 22 }, (_, i) =>
    queue.run(String(i), new AbortController().signal, async () => {
      peak = Math.max(++outstanding, peak)
      await Promise.resolve()
      outstanding--
      if (i === 1) throw new Error('failed')
      return i
    }),
  )
  const results = await Promise.allSettled(jobs)
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
  expect(peak).toBe(3)
  expect(outstanding).toBe(0)
})
