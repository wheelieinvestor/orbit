import type { ZeroInterval } from './payoff.ts'

export function sliceTargets(spot: number, mode: string, custom: string, zeros: ZeroInterval[]) {
  if (mode !== 'breaks' && mode !== 'custom') {
    const step = Number(mode)
    return {
      rows: [-2, -1, 0, 1, 2].map((n) => {
        const pct = step * n
        return {
          target: spot * (1 + pct / 100),
          label: n === 0 ? 'Spot' : (pct > 0 ? '+' : '') + pct + '%',
        }
      }),
      note: '',
    }
  }
  const customOK = /^(?:\d{1,9}(?:\.\d{0,4})?|\.\d{1,4})$/.test(custom)
  const values =
    mode === 'breaks'
      ? zeros.flatMap((z) => [z.start, z.end]).filter(Number.isFinite)
      : customOK
        ? [Number(custom)]
        : []
  const targetName = mode === 'breaks' ? 'B/E' : 'Custom'
  const note =
    mode === 'custom'
      ? customOK
        ? ''
        : 'Enter a price from zero to 999,999,999.9999 with up to four decimals.'
      : !zeros.length
        ? 'No breakeven at expiration.'
        : zeros.some((z) => z.start !== z.end)
          ? 'Flat expiry ranges show their finite endpoints.'
          : ''
  const targets = values.filter((v) => Math.abs(v - spot) > 1e-7)
  const rows = [...new Set([spot, ...targets])]
    .sort((a, b) => a - b)
    .map((target) => ({
      target,
      label:
        target !== spot
          ? targetName
          : targets.length === values.length
            ? 'Spot'
            : 'Spot · ' + targetName,
    }))
  return { rows, note }
}
