// Prioritize the new selection even when its request was already queued by a large scan.
// A slot transfers directly to the next waiter on release, without double admission.
export class CloseQueue {
  private running = 0
  private waiting: { symbol: string; start: () => void }[] = []
  constructor(private readonly limit = 3) {}
  prioritize(symbol: string) {
    const index = this.waiting.findIndex((item) => item.symbol === symbol)
    if (index > 0) this.waiting.unshift(...this.waiting.splice(index, 1))
  }
  async run<T>(symbol: string, signal: AbortSignal, load: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    if (this.running < this.limit) this.running++
    else
      await new Promise<void>((resolve, reject) => {
        const job = {
          symbol,
          start: () => {
            signal.removeEventListener('abort', cancel)
            resolve()
          },
        }
        const cancel = () => {
          const i = this.waiting.indexOf(job)
          if (i !== -1) this.waiting.splice(i, 1)
          reject(signal.reason)
        }
        signal.addEventListener('abort', cancel, { once: true })
        this.waiting.push(job)
      })
    try {
      signal.throwIfAborted()
      return await load()
    } finally {
      const next = this.waiting.shift()
      if (next) next.start()
      else this.running--
    }
  }
}
