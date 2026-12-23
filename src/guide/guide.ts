import { allowed, type Destination } from '../desktop/destinations.ts'
import { guideEntries } from './entries.ts'
export interface GuideEntry {
  id: string
  title: string
  url: string
  target: Destination | null
  how: string
  limit: string
  terms: string
}
export const areas = [
  'All sections',
  'Getting started',
  'Left sidebar',
  'Monitor',
  'Trade',
  'Analyze',
  'Scan',
  'MarketWatch',
  'Charts',
  'Bookmap',
  'Tools',
  'Other features',
  'More workflows',
  'Desk shortcuts',
] as const
export const section = (entry: GuideEntry) => areas[Number(entry.id.split('.')[0])]
const normalize = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\p{M}®]/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const index = guideEntries.map((entry) => {
  const { title, target, terms, how, limit } = entry
  const head = normalize(title)
  return {
    entry,
    head,
    terms: normalize(terms),
    body: normalize([title, terms, target?.group, target?.label, section(entry), how, limit].join(' ')),
  }
})
export function matchesFor(input: string, area: string) {
  const term = normalize(input)
  const tokens = term.split(' ').filter(Boolean)
  return index
    .filter(
      (row) =>
        (area === areas[0] || area === section(row.entry)) && tokens.every((t) => row.body.includes(t)),
    )
    .map((row) => ({
      entry: row.entry,
      rank: !term
        ? 0
        : row.head === term
          ? 0
          : row.head.startsWith(term)
            ? 1
            : row.head.includes(term)
              ? 2
              : row.terms.includes(term)
                ? 3
                : tokens.every((t) => (row.head + ' ' + row.terms).includes(t))
                  ? 4
                  : 5,
    }))
    .sort((a, b) => a.rank - b.rank)
    .map((r) => r.entry)
}
export function accessFor(entry: GuideEntry, connected: boolean, _portfolio: boolean) {
  if (!entry.target) return 'Unavailable'
  if (!allowed(entry.target, connected)) return 'Hosted edition only'
  return 'Open'
}
export const destinationLabel = (d: Destination) =>
  d.group === 'Go to' ? d.label : d.group + ' → ' + d.label
