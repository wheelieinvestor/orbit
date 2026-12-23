import { ids, studies, newStudy, type Indicator } from './indicators.ts'
import { additionalTitles } from './studyExtensionTitles.ts'

// Familiar catalog names are search aliases. The details in the study editor
// describe the actual algorithm and the choices available on this desk.
const aliases: Partial<Record<Indicator, string>> = {
  bb: 'BollingerBands',
  kc: 'KeltnerChannels',
  dc: 'PriceChannel',
  wma: 'MovAvgWeighted WeightedMovingAverage',
  hma: 'HullMovingAvg HullMovingAverage',
  rma: 'WildersSmoothing WilderMovingAverage SMMA',
  vwma: 'VolumeWeightedMovingAverage',
  dema: 'DoubleExponentialMovingAverage',
  tema: 'TripleExponentialMovingAverage',
  regression: 'LinearRegCurve LinearRegrIndicator LSMA',
  rsi: 'RelativeStrengthIndex',
  stoch: 'StochasticFast FastStochastic',
  stochRsi: 'StochRSI',
  adx: 'AverageDirectionalIndex DMI DIPlus DIMinus',
  williams: 'WilliamsPercentR',
  percentB: 'BollingerPercentB',
  ad: 'AccDist',
  pivots: 'PivotPoints',
  vwapBands: 'VolumeWeightedAveragePrice',
  aroon: 'AroonIndicator',
  cmo: 'ChandeMomentumOscillator',
  dpo: 'DetrendedPriceOsc',
  slope: 'LinearRegressionSlope',
  rSquared: 'RSquared',
  elder: 'Ray RayBearPower RayBullPower',
  pvt: 'PriceAndVolumeTrend',
  pvi: 'PositiveVolumeIndex NegativeVolumeIndex NVI',
  ease: 'EaseOfMovement',
  force: 'ForceIndex',
  acceleration: 'AccelerationDecelerationOsc',
  realized: 'HistoricalVolatility',
  envelope: 'MovAvgEnvelope',
  starc: 'StollerAverageRangeChannel',
  emaRibbon: 'MovAvgExpRibbon ExponentialMovingAverageRibbon',
  superSmoother: 'EhlersSuperSmootherFilter',
  power: 'BalanceOfPower',
  threeTen: 'LBR_ThreeTenOscillator',
  priceOsc: 'PriceOsc',
  slowStoch: 'StochasticSlow',
  relativeVolumeSd: 'RelativeVolumeStDev',
  facilitation: 'MktFacilitationIdx',
  tr: 'TrueRangeIndicator',
  vwMacd: 'VolumeWeightedMovingAverageConvergenceDivergence',
  williamsAD: 'AccumDistBuyPr',
  kama: 'MovAvgAdaptive',
  triangular: 'MovAvgTriangular FIR_TriangleWeighting',
  awesome: 'ElliotOscillator',
  roc: 'PercentChg',
  displacedClose: 'Displacer',
  dmiReversal: 'DMI_ReversalAlerts',
  pressureVolume: 'AccumDistPrVol',
  emaPair: 'MovAvgTwoLines',
  averageBands: 'MovAvgBands',
  maCross: 'MovingAvgCrossover',
  fullStoch: 'StochasticFull',
  stochDiff: 'StochasticFullDiff',
  averageWidth: 'MovAvgBandWidth',
  returnDeviation: 'VolatilityStdDev',
  modifiedObv: 'OnBalanceVolumeModified',
  vpn: 'VPNIndicator',
  variableMa: 'VIDYA VariableIndexDynamicAverage',
  rangeCompression: 'Derrico ADPhases',
  regChannel: 'LinearRegressionChannel LinearRegChannel LRC',
  adaptiveEma: 'AdaptiveExponentialMovingAverage',
  swingTotal: 'AccumulativeSwingIndex',
  moneyFlowOsc: 'MFO',
  volumeFlow: 'VFI',
}
for (const [title, id] of Object.entries(additionalTitles))
  aliases[id] = (aliases[id] ?? '') + ' ' + title
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replaceAll('²', '2')
    .replaceAll('%', 'percent')
    .replaceAll(/[^a-z0-9]/g, '')
const index = ids
  .map((id) => {
    const def = studies[id]
    const terms = [id, def.name, def.short, def.group, ...(aliases[id] ?? '').split(' ')].map(normalize)
    return { id, terms }
  })
  .sort((a, b) => studies[a.id].name.localeCompare(studies[b.id].name, 'en'))

// These tools already live in other chart controls. Direct a search to the
// right place instead of suggesting an unrelated variant or a duplicate plot.
const shortcuts = new Map([
  ['ema', 'Exponential MA'],
  ['movavgexponential', 'Exponential MA'],
  ['sma', 'Simple MA'],
  ['simplemovingavg', 'Simple MA'],
  ['macd', 'MACD'],
  ['vwap', 'Session VWAP'],
  ['sessionvwap', 'Session VWAP'],
  ['volumeprofile', 'Visible volume profile'],
  ['visiblevolumeprofile', 'Visible volume profile'],
])
export function studyShortcut(query: string) {
  const key = normalize(query)
  if (key === 'monkeybars' || key === 'tpoprofile')
    return 'Open Chart style and choose Monkey Bars for a time-price profile.'
  if (key === 'anchoredvwap' || key === 'avwap')
    return 'Open Draw and choose Anchored VWAP to pick the starting bar.'
  if (key === 'comparison' || key === 'compare')
    return 'Use Compare on the chart toolbar to add another symbol.'
  const control = shortcuts.get(key)
  return control ? 'Find ' + control + ' above the study library in this menu.' : ''
}

export function searchStudies(query: string) {
  const tokens = query.trim().split(/\s+/).map(normalize).filter(Boolean)
  const key = tokens.join('')
  const results = index
    .filter(
      ({ terms }) =>
        terms.some((term) => term.includes(key)) ||
        tokens.every((token) => terms.some((term) => term.includes(token))),
    )
    .map(({ id }) => id)
  // The two studies have the same normalized name but use unrelated data.
  // Keep both discoverable for a text search and prioritize the catalog title.
  if (/^accumulationdistribution$/i.test(query.trim()) && results.includes('rangeCompression'))
    return ['rangeCompression' as const, ...results.filter((id) => id !== 'rangeCompression')]
  return results
}
export function studyFromSearch(id: Indicator, query: string) {
  const preset = newStudy(id)
  if (id === 'regChannel' && normalize(query) === 'linearregch50') preset.factor = 50
  return preset
}
export function studyFavorites(raw: unknown): Indicator[] {
  if (!Array.isArray(raw)) return []
  const found = new Set(raw.slice(0, ids.length))
  return ids.filter((id) => found.has(id))
}
