import type { OriginatorPurchase } from './originatorPurchase'

type Quote = { unit: string; amount: number } | null
type SetupRun = {
  observed: { map_count: number | null }
  economics: { divine_price_chaos: number | null }
  covens?: {
    threads?: readonly { id: string; paid: number; granted: number; paused: boolean; price_each: Quote }[] | null
    enchants?: readonly { id: string; used: number; price_each: Quote }[] | null
    ember?: { id: string; price_each: Quote } | null
    ember_used?: number | null
    deified_maps?: number | null
    originator_purchase?: OriginatorPurchase
  } | null
}
export function pooledSetup(runs: readonly SetupRun[] | null, expected: number | null, maps: number | null) {
  if (!runs || runs.length < 2 || runs.length !== expected || !maps ||
      runs.some(r => !r.covens || !r.observed.map_count) ||
      runs.reduce((n,r) => n + (r.observed.map_count ?? 0), 0) !== maps) return null
  const items = new Map<string, { key: string; id: string; quantity: string; weight: number; sum: number; known: boolean; runs: number; kind: 'thread' | 'enchant' }>()
  let bought = 0, purchasedRuns = 0, paid: number | null = 0
  for (const r of runs) {
    const data = r.covens!, count = r.observed.map_count!
    const occurrences = new Map<string, number>()
    function add(id: string, quantity: string, price: Quote, weight: number, kind: 'thread' | 'enchant') {
      const group = JSON.stringify([kind, id, quantity])
      const occurrence = occurrences.get(group) ?? 0
      occurrences.set(group, occurrence + 1)
      const key = group + occurrence
      const item = items.get(key) ?? { key, id, quantity, weight: 0, sum: 0, known: true, runs: 0, kind }
      const rate = price?.unit === 'divine' && price.amount !== 0 ? r.economics.divine_price_chaos : 1
      item.known &&= price != null && rate != null && rate > 0
      item.sum += (price?.amount ?? 0) * (rate ?? 0) * weight
      item.weight += weight
      item.runs++
      items.set(key, item)
    }
    for (const t of data.threads ?? []) add(t.id, '×' + t.paid + (t.granted ? ' + ' + t.granted + ' granted' : '') + (t.paused ? ' · paused' : ''), t.price_each, count, 'thread')
    for (const e of data.enchants ?? []) if (e.used > 0) add(e.id, '', e.price_each, e.used, 'enchant')
    if (data.ember && !data.enchants?.some(e => e.id.startsWith('allflame-')) && (data.ember_used ?? count) > 0)
      add(data.ember.id, '', data.ember.price_each, data.ember_used ?? count, 'enchant')
    if (!data.enchants && data.deified_maps) add('divine-vessel', '', null, data.deified_maps, 'enchant')
    const p = data.originator_purchase
    if (p?.bought) {
      bought += p.bought
      purchasedRuns++
      paid = p.total_paid_chaos === null || paid === null ? null : paid + p.total_paid_chaos
    }
  }
  const coverage = (n: number) => n === expected ? '' : ' · ' + n + ' of ' + expected + ' runs'
  const purchaseCoverage = runs.some(run => !run.covens?.originator_purchase)
    ? ' · recorded in ' + purchasedRuns + ' of ' + expected + ' runs'
    : coverage(purchasedRuns)
  return { items: [...items.values()].map(item => ({ ...item, coverage: coverage(item.runs), price: item.known && item.weight ? item.sum / item.weight : null })),
    purchase: bought ? { bought, total_paid_chaos: paid } : null, purchaseCoverage }
}
