import { expect, it } from 'vitest'
import type { SafeRun } from '../../../shared/safeStrategy'
import { editRequestBytes, validStrategyEdit, type StrategyEdit } from '../../../shared/strategyEdits'
import { readListing } from '../../../shared/shareListing'
import { notesAllowanceText } from './editorNotesBudget'
import { sharedEnchantPrices, previewRunCosts } from './runCostEditor'
import { cardOverflowMessage } from './exportBudget'

const id = '88888888-8888-4888-8888-888888888888'
it('adds a missing unit price to the recorded rolling costs once for every map', () => {
  const run = { ordinal: 2, observed: { map_count: 320 }, cost_split: { map_and_rolling_chaos: 80, threads_after_savings_chaos: 243.2 },
    economics: { total_invest_chaos: 323.2, net_profit_chaos: 10000 } } as SafeRun
  const draft = { map_and_rolling_chaos: 500 }
  const result = previewRunCosts(run, draft, 20)
  expect(result.correction).toEqual({ ordinal: 2, map_and_rolling_chaos: 6480 })
  expect(result.investment).toBe(6723.2)
  expect(result.net).toBe(3600)
  expect(previewRunCosts(run, draft, '').changed).toBe(false)
  expect(previewRunCosts(run, {}, 0).changed).toBe(false)
  expect(previewRunCosts(run, draft).correction.map_and_rolling_chaos).toBe(500)
  expect(previewRunCosts(run, {}, 0.125).delta).toBe(40)
  expect(() => previewRunCosts(run, {}, -1)).toThrow()
  expect(() => previewRunCosts(run, {}, 1e12)).toThrow()
})
it('preserves Unicode strategy titles and rejects control and direction characters on edit', () => {
  const edit = (title: string) => validStrategyEdit({ kind: 'edit_strategy_details', intent: { strategy_id: id, revision: 1, fields: { title } } })
  expect(edit('Bösartige Karte – Test')).toBe(true)
  for (const unsafe of ['\u0007','\u0085','\u200f','\u202e','\u2066']) expect(edit('A' + unsafe + 'B')).toBe(false)
})
it('checks field length independently from the UTF-8 request size', () => {
  const edit = (notes: string): StrategyEdit => ({ kind: 'edit_strategy_details', intent: { strategy_id: id, revision: 1, fields: { notes } } })
  expect(validStrategyEdit(edit('a'.repeat(4000)))).toBe(true)
  expect(validStrategyEdit(edit('a'.repeat(4001)))).toBe(false)
  expect(editRequestBytes(edit('界'.repeat(3200)))).toBeGreaterThan(8192)
  expect(editRequestBytes(edit('a'.repeat(4000)))).toBeLessThan(8192)
})
it('shares only common per-map prices in their recorded currency and applies each cost delta once', () => {
  const run = (count: number, unit: 'chaos' | 'divine') => ({
    ordinal: 1, observed: { map_count: count }, economics: { divine_price_chaos: 140, total_invest_chaos: 50000, net_profit_chaos: 20000 },
    cost_split: { map_and_rolling_chaos: 7640, threads_after_savings_chaos: 4931.36 },
    covens: { enchants: [{ id: 'divine-vessel', used: count, price_each: { unit, amount: 2 } }] },
  }) as SafeRun
  const single = run(74, 'chaos')
  expect(sharedEnchantPrices([single])).toEqual([])
  expect(sharedEnchantPrices([single, run(100, 'divine')])).toEqual([])
  expect(sharedEnchantPrices([single, run(100, 'chaos')]).map(f => f.key)).toEqual(['divine-vessel'])
  const preview = previewRunCosts(single, { 'divine-vessel': 3, threads_after_savings_chaos: 5031.36 })
  expect(preview.delta).toBe(174)
  expect(preview.net).toBe(19826)
})
it('reports remaining notes space and shows only the count beside the overflow hint', () => {
  expect(notesAllowanceText(240,320,true)).toContain('About 197 of your 320')
  expect(notesAllowanceText(24,320,true)).toContain('About 23 of your 320')
  expect(notesAllowanceText(32,320,true)).toContain('About 0 of your 320')
  expect(notesAllowanceText(240,60)).toBe('Discord card: about 180 characters left for notes.')
  expect(notesAllowanceText(240,320)).toBe('About 240 of your 320 characters will appear on Discord. The app and website will show all 320.')
  expect(cardOverflowMessage(2020,true)).toBe('The Discord card is 20 characters over the 2,000-character limit.')
})
it('requires a current removal proof and refuses to adopt a successor from another attempt', () => {
  expect(readListing({ status:'moderator_removed' })).toEqual({status:'moderator_removed'})
  for (const reason of ['public_name_inactive','unsupported_league','league_ended','frozen'])
    expect(readListing({status:'restricted',reason})).toEqual({status:reason})
  expect(readListing({status:'author_removed',removal_id:id,successor:{id}})).toEqual({status:'unknown'})
  expect(readListing({status:'author_removed'})).toEqual({status:'unknown'})
})
