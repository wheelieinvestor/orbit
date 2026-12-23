import type { Entry } from './indicators.ts'

export const aqua = '#59dcce',
  pink = '#ff93c1',
  blue = '#77c1ff',
  amber = '#ffbf66',
  violet = '#caa5ff',
  green = '#98d877',
  red = '#ff7c80'

export const overlay = (
  name: string,
  short: string,
  period: number,
  color: string,
  options: Partial<Entry> = {},
): Entry => ({ name, short, period, color, group: 'Overlay', ...options })
export const momentum = (
  name: string,
  short: string,
  period: number,
  color: string,
  levels: number[] = [0],
  note?: string,
): Entry => ({ name, short, period, color, group: 'Momentum', levels, note })
export const volatility = (
  name: string,
  short: string,
  period: number,
  color: string,
  options: Partial<Entry> = {},
): Entry => ({ name, short, period, color, group: 'Volatility', ...options })
export const flow = (
  name: string,
  short: string,
  period: number,
  color: string,
  levels: number[] = [0],
  note?: string,
): Entry => ({ name, short, period, color, group: 'Volume', volume: true, levels, note })
