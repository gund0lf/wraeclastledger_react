import { expect, it } from 'vitest'
import { pooledSetup } from '../../../shared/pooledSetup'

function run(maps: number, amount: number | null, unit = 'chaos', rate: number | null = 150) {
  return { observed: { map_count: maps }, economics: { divine_price_chaos: rate },
    covens: { threads: [{ id: 'breach-thread', paid: 8, granted: 0, paused: false, price_each: amount === null ? null : { amount, unit } }],
      originator_purchase: { bought: 0, total_paid_chaos: 0 } } }
}
it('weights unit prices by maps using the rate recorded in each run, independently of quantity', () => {
  const view = pooledSetup([run(100, 0.02, 'divine', 150), run(320, 4)], 2, 420)!
  expect(view.items[0].price).toBeCloseTo((300 + 1280) / 420)
  expect(view.items[0].quantity).toBe('×8')
})
it('keeps duplicates, grants and paused slots distinct and shows partial coverage', () => {
  const a = run(80, 4), b = run(40, 4)
  a.covens.threads.push({ ...a.covens.threads[0] })
  b.covens.threads[0] = { ...b.covens.threads[0], paid: 0, granted: 1, paused: true }
  expect(pooledSetup([a, b], 2, 120)?.items.map(i => [i.quantity, i.coverage])).toEqual([
    ['×8',' · 1 of 2 runs'], ['×8',' · 1 of 2 runs'], ['×0 + 1 granted · paused',' · 1 of 2 runs']])
})
it('keeps missing prices and missing exchange rates distinct from an explicit zero', () => {
  expect(pooledSetup([run(1, null),run(2, 4)],2,3)?.items[0].price).toBeNull()
  expect(pooledSetup([run(1, 1, 'divine', null),run(2, 4)],2,3)?.items[0].price).toBeNull()
  expect(pooledSetup([run(1, 0, 'divine', null),run(2, 0)],2,3)?.items[0].price).toBe(0)
})
it('sums purchases only after the run count and map coverage match', () => {
  const a = run(80, 3), b = run(40, 3)
  a.covens.originator_purchase = { bought: 100, total_paid_chaos: 2000 }
  expect(pooledSetup([a,b], 2, 120)).toMatchObject({ purchase: a.covens.originator_purchase, purchaseCoverage: ' · 1 of 2 runs' })
  const legacy = { ...b, covens: { threads: b.covens.threads } }
  expect(pooledSetup([a,legacy], 2, 120)?.purchaseCoverage).toBe(' · recorded in 1 of 2 runs')
  b.covens.originator_purchase = { bought: 50, total_paid_chaos: 1250 }
  expect(pooledSetup([a,b], 2, 120)).toMatchObject({ purchase: { bought: 150, total_paid_chaos: 3250 }, purchaseCoverage: '' })
  expect(pooledSetup([a,b], 3, 120)).toBeNull()
  expect(pooledSetup([a,b], 2, 121)).toBeNull()
})
