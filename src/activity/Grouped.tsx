import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { OptionPrint } from '../../shared/activity.ts'
import { money, unitPrice } from '../lib/format.ts'
import { byContract, contractLabel } from './model.ts'

const orderLabels = {
  size: 'Contracts',
  prints: 'Prints',
  value: 'Value',
  weighted: 'Size-weighted price',
  latest: 'Latest time',
}
type Key = keyof typeof orderLabels
export function Grouped({ rows, open }: { rows: OptionPrint[]; open: (id: string) => void }) {
  const [sort, order] = useState<{ key: Key; ascending: boolean }>({ key: 'size', ascending: false })
  const groups = byContract(rows)
  groups.sort((a, b) => {
    const x = a[sort.key],
      y = b[sort.key]
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return (sort.ascending ? 1 : -1) * (x > y ? 1 : x < y ? -1 : 0)
  })
  return (
    <div className="oa-scroll" tabIndex={0} aria-label="Scroll contract totals">
      <table aria-label="Activity by contract">
        <thead>
          <tr>
            <th>
              <span>Ticker</span>
            </th>
            <th>
              <span>Contract</span>
            </th>
            {(Object.keys(orderLabels) as Key[]).map((k) => (
              <th
                key={k}
                aria-sort={sort.key === k ? (sort.ascending ? 'ascending' : 'descending') : undefined}
              >
                <button onClick={() => order({ key: k, ascending: sort.key === k && !sort.ascending })}>
                  {orderLabels[k]}
                  {sort.key === k && (sort.ascending ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const p = g.list[0]
            return (
              <tr key={g.id} onClick={() => open(g.id)}>
                <td>
                  <button aria-label={'View prints for ' + p.contract.code}>{p.symbol}</button>
                </td>
                <td className={'oa-' + p.contract.right}>{contractLabel(p)}</td>
                <td>{g.size.toLocaleString('en-US')}</td>
                <td>{g.prints}</td>
                <td>{money(g.value)}</td>
                <td>{unitPrice(g.weighted)}</td>
                <td>{g.latest}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
