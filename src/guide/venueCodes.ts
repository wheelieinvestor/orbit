// Never infer the protocol of a provider's "exchange" field from its text.
// A single identifier may mean different things in each of the four sources.
export const references = {
  schwab: 'https://toslc.thinkorswim.com/center/howToTos/thinkManual/Miscellaneous/Exchange-Codes',
  Stocks: 'https://www.utpplan.com/DOC/UtpBinaryOutputSpec.pdf#page=41',
  Options: 'https://cdn.opraplan.com/documents/OPRA_Pillar_Output_Specification.pdf#page=18',
} as const

export type Instrument = 'Stocks' | 'Options'
type CodeBook = Record<string, string>
const desktop: Record<Instrument, CodeBook> = {
  Stocks: {
    A: 'NYSE Amex',
    B: 'BOX',
    C: 'CINN',
    D: 'ECN Best',
    F: 'MF/MM',
    I: 'ISEG',
    J: 'EDGA',
    K: 'EDGX',
    M: 'CHXE',
    N: 'NYSE Arca',
    Q: 'Nasdaq',
    S: 'Nasdaq SC',
    T: 'Nasdaq INT',
    U: 'OTCBB',
    V: 'OTC Other',
    W: 'Cboe',
    X: 'PHLX',
    Y: 'BATS Y',
    Z: 'BATS',
  },
  Options: {
    A: 'NYSE Amex',
    B: 'BOX',
    C: 'Cboe',
    E: 'EDGX',
    H: 'ISE Gemini',
    I: 'ISE',
    J: 'ISE Mercury',
    K: 'EDGX',
    M: 'MIAX',
    N: 'NYSE Arca',
    P: 'PSE',
    Q: 'Nasdaq',
    T: 'Nasdaq BX',
    U: 'MEMX',
    W: 'C2',
    X: 'PHLX',
    Z: 'BATS',
  },
}
const plans: Record<Instrument, CodeBook> = {
  Stocks: {
    A: 'NYSE American',
    B: 'Nasdaq Texas',
    C: 'NYSE National',
    D: 'FINRA',
    E: 'SIP message',
    F: 'TXSE',
    G: '24X',
    H: 'MIAX Pearl',
    I: 'Nasdaq ISE',
    J: 'Cboe EDGA',
    K: 'Cboe EDGX',
    L: 'LTSE',
    M: 'NYSE Texas',
    N: 'NYSE',
    P: 'NYSE Arca',
    Q: 'Nasdaq',
    U: 'MEMX',
    V: 'IEX',
    W: 'Cboe',
    X: 'Nasdaq PHLX',
    Y: 'Cboe BYX',
    Z: 'Cboe BZX',
  },
  Options: {
    A: 'NYSE American',
    B: 'BOX',
    C: 'Cboe',
    D: 'MIAX Emerald',
    E: 'Cboe EDGX',
    G: 'MX2',
    H: 'Nasdaq GEMX',
    I: 'Nasdaq ISE',
    J: 'Nasdaq MRX',
    M: 'MIAX',
    N: 'NYSE Arca',
    O: 'OPRA message',
    P: 'MIAX Pearl',
    Q: 'Nasdaq Options Market',
    S: 'MIAX Sapphire',
    T: 'Nasdaq BX',
    U: 'MEMX',
    V: 'IEX Options',
    W: 'Cboe C2',
    X: 'Nasdaq PHLX',
    Z: 'Cboe BZX',
  },
}

export function venueMatches(group: Instrument, text: string) {
  const query = text.trim().toUpperCase()
  const labels = desktop[group],
    ids = plans[group]
  return [...new Set([...Object.keys(labels), ...Object.keys(ids)])]
    .sort()
    .map((code) => ({ code, display: labels[code], feed: ids[code] }))
    .filter(({ code, display, feed }) =>
      query.length === 1
        ? code === query
        : [display, feed].some((s) => s?.toUpperCase().includes(query)),
    )
}
