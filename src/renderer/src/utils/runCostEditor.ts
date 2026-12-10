import type { SafeRun } from '../../../shared/safeStrategy'
import type { RunCorrection } from '../../../shared/strategyEdits'
import { hasItemizedEmbers } from '../../../shared/covensShareCosts'
import { enchantName } from './covensCardCosts'

export interface CostInput { key: string; label: string; amount: number; unit: string; multiplier: number }
function chiselLabel(chisel: {name:string;maps:number;split:boolean}) {
  const count = chisel.maps === 1 ? 'map' : 'maps'
  return chisel.name + ' chisel price (' + chisel.maps + ' ' + count + (chisel.split ? ', split cost' : '') + ')'
}

export function editableCosts(run: SafeRun, allowChisel = false): CostInput[] {
  const split = run.cost_split, count = run.observed.map_count, total = run.economics.total_invest_chaos
  if (!split || !count || total === null) return []
  const fields: CostInput[] = [
    { key: 'map_and_rolling_chaos', label: 'Map and rolling costs (whole run)', amount: split.map_and_rolling_chaos, unit: 'c', multiplier: 1 },
    { key: 'threads_after_savings_chaos', label: 'Thread cost after Atlas savings (whole run)', amount: split.threads_after_savings_chaos, unit: 'c', multiplier: 1 },
  ]
  const chisel = allowChisel && run.chisel_quote
  if (chisel) fields.push({
    key: 'chisel_price', amount: chisel.price, unit: 'c each', multiplier: chisel.maps / (chisel.split ? 2 : 1),
    label: chiselLabel(chisel)
  })
  if (allowChisel && run.chisel_rows) {
    for (const row of run.chisel_rows) fields.push({
      key: 'chisel:' + row.name, label: chiselLabel(row),
      amount: row.price, unit: 'c each', multiplier: row.maps / (row.split ? 2 : 1)
    })
  }
  const covens = run.covens
  if (!covens) return fields
  const rows = [...(covens.enchants ?? [])]
  if (covens.ember && !hasItemizedEmbers(covens)) rows.push({ ...covens.ember, used: covens.ember_used ?? count })
  const enchants: CostInput[] = []
  let accounted = split.map_and_rolling_chaos + split.threads_after_savings_chaos
  for (const row of rows) {
    if (!row.used) continue
    const price = row.price_each
    if (!price) return fields
    const rate = price.unit === 'divine' ? run.economics.divine_price_chaos : 1
    if (!rate || rate <= 0) return fields
    const multiplier = row.used * rate
    accounted += multiplier * price.amount
    enchants.push({ key: row.id, label: enchantName(row.id) + ' price · ' + row.used + ' maps', amount: price.amount,
      unit: price.unit === 'chaos' ? 'c each' : 'd each', multiplier })
  }
  return accounted - total <= 4 * Number.EPSILON * accounted ? [...fields, ...enchants] : fields
}

export function previewRunCosts(run: SafeRun, draft: Record<string, number | string>, missingMapPrice?: number | string, allowChisel = false) {
  if (missingMapPrice !== undefined && run.cost_split && run.observed.map_count) {
    const price = missingMapPrice === '' ? 0 : missingMapPrice
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) throw Error('Enter a non-negative map price.')
    const total = run.cost_split.map_and_rolling_chaos + price * run.observed.map_count
    if (total > 1e12) throw Error('The combined map and rolling cost exceeds the maximum run total.')
    draft = { ...draft, map_and_rolling_chaos: total }
  }
  const correction: RunCorrection = { ordinal: run.ordinal }
  let delta = 0
  for (const field of editableCosts(run,allowChisel)) {
    if (!(field.key in draft) || draft[field.key] === field.amount) continue
    const amount = draft[field.key]
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) throw Error('Enter a non-negative cost.')
    if (field.key === 'chisel_price' || field.key === 'map_and_rolling_chaos' || field.key === 'threads_after_savings_chaos') correction[field.key] = amount
    else if (field.key.startsWith('chisel:')) (correction.chisel_prices ??= []).push({name:field.key.slice('chisel:'.length),price:amount})
    else (correction.enchant_prices ??= []).push({ id: field.key, amount })
    delta += (amount - field.amount) * field.multiplier
  }
  return { correction, changed: Object.keys(correction).length > 1, delta,
    investment: run.economics.total_invest_chaos === null ? null : run.economics.total_invest_chaos + delta,
    net: run.economics.net_profit_chaos === null ? null : run.economics.net_profit_chaos - delta }
}

export function sharedEnchantPrices(runs: SafeRun[]) {
  if (runs.length < 2) return []
  const fields = runs.map(run=>editableCosts(run))
  return fields[0].filter(f => f.unit.endsWith(' each') &&
    fields.every(list => list.some(candidate => candidate.key === f.key && candidate.unit === f.unit)))
}
