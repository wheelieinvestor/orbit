import { study } from './script.ts'

export type BuilderMode = 'Strategy' | 'Scan'
export const comparisons = [
  'crosses above',
  'crosses below',
  'crosses',
  '>',
  '>=',
  '<',
  '<=',
  '==',
  '!=',
] as const
export type Comparison = (typeof comparisons)[number]
export const choices = {
  Close: { axis: 'price', expression: 'close' },
  Open: { axis: 'price', expression: 'open' },
  High: { axis: 'price', expression: 'high' },
  Low: { axis: 'price', expression: 'low' },
  EMA: { axis: 'price', expression: 'ExpAverage(close, $)', period: 8 },
  SMA: { axis: 'price', expression: 'Average(close, $)', period: 20 },
  WMA: { axis: 'price', expression: 'WMA(close, $)', period: 9 },
  Wilder: { axis: 'price', expression: 'WildersAverage(close, $)', period: 14 },
  Hull: { axis: 'price', expression: 'MovingAverage(AverageType.HULL, close, $)', period: 21 },
  'Prior high': { axis: 'price', expression: 'Highest(high, $)[1]', period: 20 },
  'Prior low': { axis: 'price', expression: 'Lowest(low, $)[1]', period: 20 },
  RSI: { axis: 'rsi', expression: 'RSI($)', period: 14 },
  ATR: { axis: 'range', expression: 'ATR($)', period: 14 },
  'MACD value': { axis: 'macd', expression: 'MACD().Value' },
  'MACD signal': { axis: 'macd', expression: 'MACD().Avg' },
  'MACD diff': { axis: 'macd', expression: 'MACD().Diff' },
  Volume: { axis: 'volume', expression: 'volume' },
  'Average volume': { axis: 'volume', expression: 'Average(volume, $)[1]', period: 20 },
  'Relative volume': { axis: 'ratio', expression: '(volume / Average(volume, $)[1])', period: 20 },
  'Change (%)': { axis: 'percent', expression: '(100 * (close / close[$] - 1))', period: 1 },
  Value: { axis: 'constant', expression: '' },
} as const
export type Field = keyof typeof choices
export interface Operand {
  field: Field
  parameter: string
}
export interface Rule {
  left: Operand
  operator: Comparison
  right: Operand
  within: string
}
export interface Group {
  join: 'all' | 'any'
  rules: Rule[]
}
export interface Plan {
  entry: Group
  exit: Group
}
export const maxRules = 3
export function operand(field: Field, parameter?: number): Operand {
  const spec = choices[field]
  return { field, parameter: String(parameter ?? ('period' in spec ? spec.period : 0)) }
}
function rule(left: Operand, operator: Comparison, right: Operand, lookback = 1): Rule {
  return { left, operator, right, within: String(lookback) }
}
export function addedRule() {
  return rule(operand('Close'), '>', operand('SMA'))
}
export const presets = {
  'EMA crossover': () => ({
    entry: { join: 'all', rules: [rule(operand('EMA', 8), 'crosses above', operand('EMA', 21))] },
    exit: { join: 'all', rules: [rule(operand('EMA', 8), 'crosses below', operand('EMA', 21))] },
  }),
  'RSI recovery': () => ({
    entry: {
      join: 'all',
      rules: [
        rule(operand('RSI'), 'crosses above', operand('Value', 30)),
        rule(operand('Close'), '>', operand('SMA', 50)),
      ],
    },
    exit: {
      join: 'any',
      rules: [
        rule(operand('RSI'), '>=', operand('Value', 65)),
        rule(operand('Close'), '<', operand('SMA', 50)),
      ],
    },
  }),
  'MACD crossover': () => ({
    entry: {
      join: 'all',
      rules: [rule(operand('MACD value'), 'crosses above', operand('MACD signal'))],
    },
    exit: { join: 'all', rules: [rule(operand('MACD value'), 'crosses below', operand('MACD signal'))] },
  }),
  'Volume breakout': () => ({
    entry: {
      join: 'all',
      rules: [
        rule(operand('Close'), 'crosses above', operand('Prior high'), 3),
        rule(operand('Relative volume'), '>', operand('Value', 1.5)),
      ],
    },
    exit: { join: 'any', rules: [rule(operand('Close'), '<', operand('Prior low', 10))] },
  }),
} satisfies Record<string, () => Plan>

function period(raw: string) {
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 250)
    throw Error('Use whole periods and windows from 1 to 250 bars.')
  return String(Number(raw))
}
function formula({ field, parameter }: Operand) {
  if (!Object.hasOwn(choices, field)) throw Error('Choose a price, study or value.')
  const spec = choices[field]
  if (field === 'Value') {
    if (
      !/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(parameter) ||
      parameter.length > 22 ||
      Math.abs(Number(parameter)) > 1e15
    )
      throw Error('Enter a decimal comparison value up to 1,000,000,000,000,000.')
    return parameter
  }
  return 'period' in spec ? spec.expression.replace('$', period(parameter)) : spec.expression
}

// Emit a readable formula through a closed menu of templates. The same bounded
// parser used for manual scripts is the final check, including its token limit.
export function buildScript(plan: Plan, mode: BuilderMode) {
  if (mode !== 'Strategy' && mode !== 'Scan') throw Error('Choose a strategy or scan.')
  const lines: string[] = []
  const references = new Map<string, string>()
  function group(group: Group) {
    if (!['all', 'any'].includes(group.join) || group.rules.length < 1 || group.rules.length > maxRules)
      throw Error('Use one to three conditions in each group.')
    return group.rules
      .map((r) => {
        if (!comparisons.includes(r.operator) || r.left.field === 'Value')
          throw Error('Choose a valid comparison.')
        const a = formula(r.left)
        const b = formula(r.right)
        const n = period(r.within)
        const condition = (references.get(a) ?? a) + ' ' + r.operator + ' ' + (references.get(b) ?? b)
        return '(' + condition + (n === '1' ? '' : ' within ' + n + ' bars') + ')'
      })
      .join(group.join === 'all' ? ' and ' : ' or ')
  }
  if (mode === 'Scan') {
    lines.push('declare lower;', 'plot scan = ' + group(plan.entry) + ';')
  } else {
    const first = plan.entry.rules[0]
    if (!first) throw Error('Add an entry condition.')
    const a = formula(first.left),
      b = formula(first.right)
    const axis = choices[first.left.field].axis
    if (axis !== 'price') lines.push('declare lower;')
    references.set(a, 'primary')
    lines.push('plot primary = ' + a + ';')
    if (a !== b && (choices[first.right.field].axis === axis || first.right.field === 'Value')) {
      references.set(b, 'reference')
      lines.push('plot reference = ' + b + ';')
    }
    lines.push('enter = ' + group(plan.entry) + ';', 'exit = ' + group(plan.exit) + ';')
  }
  const code = lines.join('\n')
  study(code, [])
  return code
}
