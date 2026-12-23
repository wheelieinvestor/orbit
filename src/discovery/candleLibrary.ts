import type { Descriptor, PatternDirection } from './patterns.ts'

// Library-specific settings leave the original range-based patterns intact.
export const candleDefaults = {
  bodyLookback: 20,
  trendCloses: 3,
  trendMethod: 'ordered' as 'ordered' | 'slope',
  shortFactor: 0.5,
  advanceFactor: 1,
  shadowFactor: 2,
  nearPercent: 5,
  fractalSides: 2,
  stepPercent: 1,
  stepAmount: 0,
  stepAtr: 0,
  stepPeriod: 14,
}
export type CandleSettings = typeof candleDefaults
export function candleIssue(config: Partial<CandleSettings>) {
  const v = { ...candleDefaults, ...config }
  const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
  const real = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
  if (!whole(v.bodyLookback, 3, 100)) return 'Use 3–100 prior bars for the mean body.'
  if (!whole(v.trendCloses, 3, 20)) return 'Use 3–20 prior trend closes.'
  if (v.trendMethod !== 'ordered' && v.trendMethod !== 'slope')
    return 'Choose ordered closes or close slope.'
  if (!real(v.shortFactor, 0.05, 1)) return 'Choose a short body factor of 0.05–1.'
  if (!real(v.advanceFactor, 0.05, 1)) return 'Choose an Advance Block factor of 0.05–1.'
  if (!real(v.shadowFactor, 0.1, 10)) return 'Choose a long wick factor of 0.1–10.'
  if (!real(v.nearPercent, 0, 100)) return 'Set near prices within 0–100% of the mean body.'
  if (!whole(v.fractalSides, 2, 10)) return 'Use 2–10 bars on each side of a fractal.'
  if (
    !real(v.stepPercent, 0, 100) ||
    !real(v.stepAmount, 0, 1000000) ||
    !real(v.stepAtr, 0, 20) ||
    !whole(v.stepPeriod, 2, 100)
  )
    return 'Use 0–100% reversal, 0–1,000,000 price units and 0–20 ATR with a 2–100 bar period.'
  return ''
}

// Title, displayed name, formation bars, warm-up model and inspectable rule.
// The title is Schwab’s reference key, not an assertion of signal equivalence.
const definitions = {
  abandonedBaby: [
    'AbandonedBaby',
    'abandoned baby',
    3,
    'both',
    'A long trend candle, a doji isolated by full gaps on both sides, then an opposite candle.',
  ],
  beltHold: [
    'BeltHold',
    'belt hold',
    1,
    'both',
    'After rising closes, a long reversal body opens more than a mean body past the prior extreme. Both variants use the published uptrend condition.',
  ],
  breakaway: [
    'Breakaway',
    'breakaway',
    5,
    'both',
    'A long trend candle, a gap and three farther closes precede a long reversal into the initial gap. The fourth candle follows the trend.',
  ],
  haramiCross: [
    'HaramiCross',
    'harami cross',
    2,
    'both',
    'A long trend body contains an exact open-equals-close doji strictly between its endpoints.',
  ],
  kicking: [
    'Kicking',
    'kicking',
    2,
    'body',
    'Opposite bodies have negligible wicks. The second range gaps entirely past the first in the signal direction.',
  ],
  longLeggedDoji: [
    'LongLeggedDoji',
    'long legged doji',
    1,
    'both',
    'After a trend, a doji closes farther along it and both wicks exceed the shadow multiple of average body size.',
  ],
  marubozu: [
    'Marubozu',
    'marubozu',
    1,
    'body',
    'The body exceeds its preceding average, and both shadows are missing.',
  ],
  meetingLines: [
    'MeetingLines',
    'meeting lines',
    2,
    'both',
    'A long candle in the trend and a long opposite candle finish at the same price.',
  ],
  separatingLines: [
    'SeparatingLines',
    'separating lines',
    2,
    'both',
    'The first long body opposes the prior trend. The second long body resumes it at the same open, with no wick on the opening side.',
  ],
  sideBySideWhiteLines: [
    'SideBySideWhiteLines',
    'side-by-side white lines',
    3,
    'both',
    'After a trend candle, two up candles share an open and similar body heights. The second body gaps from the first in the trend direction.',
  ],
  threeLineStrike: [
    'ThreeLineStrike',
    'three line strike',
    4,
    'both',
    'Three long trend bodies advance with overlapping opens. The opposite fourth opens beyond all three ranges and closes past the first open.',
  ],
  triStar: [
    'TriStar',
    'TriStar',
    3,
    'both',
    'Three dojis follow a trend. The middle range gaps beyond both neighbors in the prior trend direction.',
  ],
  williamsFractal: [
    'WilliamsFractal',
    'Williams fractal',
    5,
    'fractal',
    'A low is flanked by higher lows, or a high by lower highs. A repeated extreme restarts the confirming side.',
  ],
  zigZagStepPattern: [
    'ZigZagStepPattern',
    'ZigZag step pattern',
    4,
    'step',
    'An alternating local high or low exceeds the selected reversal distance. At that pivot or one bar later, an opposite body opens inside the prior body and closes beyond it.',
  ],
  advanceBlock: [
    'AdvanceBlock',
    'advance block',
    3,
    'both',
    'Three up bodies shrink within the Advance Block factor as closes climb. Each opens inside its predecessor and the last two upper wicks are long.',
  ],
  deliberation: [
    'Deliberation',
    'deliberation',
    3,
    'body',
    'Two long up bodies and a short third candle have rising opens. The second closes higher. The third gaps up or finishes near the second close.',
  ],
  downsideGapThreeMethods: [
    'DownsideGapThreeMethods',
    'downside gap three methods',
    3,
    'both',
    'Two long down candles gap lower during a decline. The third up body spans the gap.',
  ],
  downsideTasukiGap: [
    'DownsideTasukiGap',
    'downside tasuki gap',
    3,
    'trend',
    'After two down candles separated by a downward gap, the up candle opens inside the second body and closes inside the gap.',
  ],
  eveningDojiStar: [
    'EveningDojiStar',
    'evening doji star',
    3,
    'both',
    'A long rising trend candle is followed by a doji that gaps higher. A down candle closes below the first midpoint.',
  ],
  fallingThreeMethods: [
    'FallingThreeMethods',
    'falling three methods',
    5,
    'both',
    'A long down trend candle contains three climbing short closes. The last long down candle makes a lower close.',
  ],
  hangingMan: [
    'HangingMan',
    'hanging man',
    1,
    'both',
    'After rising closes, a short body lies in the upper half with a negligible upper wick and a long lower wick.',
  ],
  identicalThreeCrows: [
    'IdenticalThreeCrows',
    'identical three crows',
    3,
    'both',
    'After an advance, three long down bodies close progressively lower. Each opens at the preceding close.',
  ],
  inNeck: [
    'InNeck',
    'in neck',
    2,
    'both',
    'After a long down trend candle, an up candle opens at a new low and closes at or just above the prior close.',
  ],
  lowPriceGappingPlay: [
    'LowPriceGappingPlay',
    'low price gapping play',
    5,
    'both',
    'A long shadowless down candle, three short bodies near its low and a long down range gapping below all four lows.',
  ],
  oneBlackCrow: [
    'OneBlackCrow',
    'one black crow',
    2,
    'both',
    'A long up candle continues the rise. A long down body opens within it and closes below its open.',
  ],
  onNeck: [
    'OnNeck',
    'on neck',
    2,
    'both',
    'A long down trend candle is followed by an up candle opening below its low and closing exactly at that low.',
  ],
  threeInsideDown: [
    'ThreeInsideDown',
    'three inside down',
    3,
    'both',
    'A long rising trend body encloses a short down body. A second down candle closes lower.',
  ],
  threeOutsideDown: [
    'ThreeOutsideDown',
    'three outside down',
    3,
    'both',
    'A long down body engulfs the prior rising trend body. A second down candle closes lower.',
  ],
  thrusting: [
    'Thrusting',
    'thrusting',
    2,
    'trend',
    'A falling trend body is followed by a rising candle opening at a new low and closing in the lower half of the prior body.',
  ],
  twoCrows: [
    'TwoCrows',
    'two crows',
    3,
    'both',
    'After a long up candle a down range gaps higher. The third down body opens inside the second body and closes inside the first.',
  ],
  upsideGapTwoCrows: [
    'UpsideGapTwoCrows',
    'upside gap two crows',
    3,
    'both',
    'After a long rising candle a down range gaps higher. A second down candle opens above the prior open and finishes between the first two bodies.',
  ],
  concealingBabySwallow: [
    'ConcealingBabySwallow',
    'concealing baby swallow',
    4,
    'both',
    'Four down candles. The first two lack wicks, the third opens below the second and wicks back into it. The last lacks wicks and covers the third range.',
  ],
  highPriceGappingPlay: [
    'HighPriceGappingPlay',
    'high price gapping play',
    5,
    'both',
    'A long shadowless up candle, three short bodies near its high and a long up range gapping above all four highs.',
  ],
  homingPigeon: [
    'HomingPigeon',
    'homing pigeon',
    2,
    'both',
    'A long down body continues a decline. A shorter down body fits strictly inside it.',
  ],
  invertedHammer: [
    'InvertedHammer',
    'inverted hammer',
    2,
    'both',
    'After a down trend candle, a short body sits in the lower half with a long upper wick and no lower wick.',
  ],
  matchingLow: [
    'MatchingLow',
    'matching low',
    2,
    'both',
    'A long down candle continues a decline and another down candle closes at the same price.',
  ],
  matHold: [
    'MatHold',
    'mat hold',
    5,
    'both',
    'After a long rising candle and a gapped-up down candle, two short closes retreat inside the first body. The fifth rises past the second open.',
  ],
  morningDojiStar: [
    'MorningDojiStar',
    'morning doji star',
    3,
    'both',
    'A long falling trend candle is followed by a doji that gaps lower. An up candle closes above the first midpoint.',
  ],
  oneWhiteSoldier: [
    'OneWhiteSoldier',
    'one white soldier',
    2,
    'both',
    'A long down candle continues the decline. A long up body opens within it and closes above its open.',
  ],
  risingThreeMethods: [
    'RisingThreeMethods',
    'rising three methods',
    5,
    'both',
    'A long up trend candle contains three falling short closes. The last long up candle makes a higher close.',
  ],
  stickSandwich: [
    'StickSandwich',
    'stick sandwich',
    3,
    'trend',
    'A down trend candle is followed by an up candle opening above its close. The last down candle matches the first close.',
  ],
  threeInsideUp: [
    'ThreeInsideUp',
    'three inside up',
    3,
    'both',
    'A long falling trend body encloses a short up body. A second up candle closes higher.',
  ],
  threeOutsideUp: [
    'ThreeOutsideUp',
    'three outside up',
    3,
    'both',
    'A long up body engulfs the prior falling trend body. A second up candle closes higher.',
  ],
  threeStarsInTheSouth: [
    'ThreeStarsInTheSouth',
    'three stars in the south',
    3,
    'both',
    'Two down candles with long lower wicks and no upper wicks shrink as lows rise. A short shadowless down candle closes within the second range.',
  ],
  uniqueThreeRiverBottom: [
    'UniqueThreeRiverBottom',
    'unique three river bottom',
    3,
    'both',
    'A long down trend body contains a down body with a long lower wick to a new low. A short up candle closes below the second close.',
  ],
  upsideGapThreeMethods: [
    'UpsideGapThreeMethods',
    'upside gap three methods',
    3,
    'both',
    'Two long up candles gap higher during a rise. The third down body spans the gap.',
  ],
  upsideTasukiGap: [
    'UpsideTasukiGap',
    'upside tasuki gap',
    3,
    'trend',
    'After two up candles separated by an upward gap, the down candle opens inside the second body and closes inside the gap.',
  ],
} as const
type Context = (typeof definitions)[keyof typeof definitions][3]
type LibraryEntry = Descriptor & { title: string; context: Context }
function candle(
  id: keyof typeof definitions,
  direction: Exclude<PatternDirection, 'Neutral'>,
  pair: boolean,
): LibraryEntry {
  const [title, label, length, context, rule] = definitions[id]
  return {
    title,
    name: pair ? direction + ' ' + label : label[0].toUpperCase() + label.slice(1),
    direction,
    length,
    context,
    rule,
    family: 'Candlestick',
  }
}
export const additionalCandles = {
  abandonedBabyUp: candle('abandonedBaby', 'Bullish', true),
  abandonedBabyDown: candle('abandonedBaby', 'Bearish', true),
  beltHoldUp: candle('beltHold', 'Bullish', true),
  beltHoldDown: candle('beltHold', 'Bearish', true),
  breakawayUp: candle('breakaway', 'Bullish', true),
  breakawayDown: candle('breakaway', 'Bearish', true),
  haramiCrossUp: candle('haramiCross', 'Bullish', true),
  haramiCrossDown: candle('haramiCross', 'Bearish', true),
  kickingUp: candle('kicking', 'Bullish', true),
  kickingDown: candle('kicking', 'Bearish', true),
  longLeggedDojiUp: candle('longLeggedDoji', 'Bullish', true),
  longLeggedDojiDown: candle('longLeggedDoji', 'Bearish', true),
  marubozuUp: candle('marubozu', 'Bullish', true),
  marubozuDown: candle('marubozu', 'Bearish', true),
  meetingLinesUp: candle('meetingLines', 'Bullish', true),
  meetingLinesDown: candle('meetingLines', 'Bearish', true),
  separatingLinesUp: candle('separatingLines', 'Bullish', true),
  separatingLinesDown: candle('separatingLines', 'Bearish', true),
  sideBySideWhiteLinesUp: candle('sideBySideWhiteLines', 'Bullish', true),
  sideBySideWhiteLinesDown: candle('sideBySideWhiteLines', 'Bearish', true),
  threeLineStrikeUp: candle('threeLineStrike', 'Bullish', true),
  threeLineStrikeDown: candle('threeLineStrike', 'Bearish', true),
  triStarUp: candle('triStar', 'Bullish', true),
  triStarDown: candle('triStar', 'Bearish', true),
  williamsFractalUp: candle('williamsFractal', 'Bullish', true),
  williamsFractalDown: candle('williamsFractal', 'Bearish', true),
  zigZagStepPatternUp: candle('zigZagStepPattern', 'Bullish', true),
  zigZagStepPatternDown: candle('zigZagStepPattern', 'Bearish', true),
  advanceBlock: candle('advanceBlock', 'Bearish', false),
  deliberation: candle('deliberation', 'Bearish', false),
  downsideGapThreeMethods: candle('downsideGapThreeMethods', 'Bearish', false),
  downsideTasukiGap: candle('downsideTasukiGap', 'Bearish', false),
  eveningDojiStar: candle('eveningDojiStar', 'Bearish', false),
  fallingThreeMethods: candle('fallingThreeMethods', 'Bearish', false),
  hangingMan: candle('hangingMan', 'Bearish', false),
  identicalThreeCrows: candle('identicalThreeCrows', 'Bearish', false),
  inNeck: candle('inNeck', 'Bearish', false),
  lowPriceGappingPlay: candle('lowPriceGappingPlay', 'Bearish', false),
  oneBlackCrow: candle('oneBlackCrow', 'Bearish', false),
  onNeck: candle('onNeck', 'Bearish', false),
  threeInsideDown: candle('threeInsideDown', 'Bearish', false),
  threeOutsideDown: candle('threeOutsideDown', 'Bearish', false),
  thrusting: candle('thrusting', 'Bearish', false),
  twoCrows: candle('twoCrows', 'Bearish', false),
  upsideGapTwoCrows: candle('upsideGapTwoCrows', 'Bearish', false),
  concealingBabySwallow: candle('concealingBabySwallow', 'Bullish', false),
  highPriceGappingPlay: candle('highPriceGappingPlay', 'Bullish', false),
  homingPigeon: candle('homingPigeon', 'Bullish', false),
  invertedHammer: candle('invertedHammer', 'Bullish', false),
  matchingLow: candle('matchingLow', 'Bullish', false),
  matHold: candle('matHold', 'Bullish', false),
  morningDojiStar: candle('morningDojiStar', 'Bullish', false),
  oneWhiteSoldier: candle('oneWhiteSoldier', 'Bullish', false),
  risingThreeMethods: candle('risingThreeMethods', 'Bullish', false),
  stickSandwich: candle('stickSandwich', 'Bullish', false),
  threeInsideUp: candle('threeInsideUp', 'Bullish', false),
  threeOutsideUp: candle('threeOutsideUp', 'Bullish', false),
  threeStarsInTheSouth: candle('threeStarsInTheSouth', 'Bullish', false),
  uniqueThreeRiverBottom: candle('uniqueThreeRiverBottom', 'Bullish', false),
  upsideGapThreeMethods: candle('upsideGapThreeMethods', 'Bullish', false),
  upsideTasukiGap: candle('upsideTasukiGap', 'Bullish', false),
}
export type CandleId = keyof typeof additionalCandles
export const isLibraryCandle = (key: string): key is CandleId => Object.hasOwn(additionalCandles, key)
export function candleMinimum(key: CandleId, config: Partial<CandleSettings>) {
  const { context, length } = additionalCandles[key]
  const body = config.bodyLookback ?? candleDefaults.bodyLookback
  const trend = config.trendCloses ?? candleDefaults.trendCloses
  if (context === 'fractal') return 2 * (config.fractalSides ?? candleDefaults.fractalSides) + 1
  if (context === 'step')
    return Math.max(4, config.stepAtr ? (config.stepPeriod ?? candleDefaults.stepPeriod) + 1 : 0)
  return length + (context === 'body' ? body : context === 'trend' ? trend : Math.max(body, trend))
}
