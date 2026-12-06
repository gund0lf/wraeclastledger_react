import type { SafeRun } from '../../../shared/safeStrategy'
import type { RunCorrection } from '../../../shared/strategyEdits'
import { costItems, priceChanges, type CostItem, type ItemEdit } from '../../../shared/runCostItems.mjs'
import { savedThreadSaving } from '../../../shared/savedThreadSaving.mjs'
import { previewRunCosts } from './runCostEditor'
import { getManifest } from './gameData'

export type NumberDraft = string | number
export type ItemDrafts = Record<string,{price?:NumberDraft;quantity?:NumberDraft}>
export const recordedCostItems = (run:SafeRun, tree:string|null) => costItems(run,savedThreadSaving(tree))
export function itemName(row:CostItem) {
  if (row.kind === 'thread') return getManifest().threads?.find(t=>t.id===row.name)?.name ?? row.name
  if (row.kind === 'orb') {
    const name = getManifest().deliriumOrbs.find(o=>o.id===row.name)?.name ?? row.name
    return /delirium orb/i.test(name) ? name : name+' Delirium Orb'
  }
  return row.name
}
function entered(value:NumberDraft) {
  if (typeof value === 'string' && !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) throw Error('Enter a non-negative number.')
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) throw Error('Enter a non-negative number.')
  return n
}
export function itemCostPreview(run:SafeRun, rows:CostItem[], items:ItemDrafts, fields:Record<string,NumberDraft>, mapPrice:NumberDraft|undefined, threadTotal:boolean, allowChisel=false) {
  const ordinary = Object.fromEntries(Object.entries(fields).filter(([key]) =>
    (key!=='map_and_rolling_chaos' || mapPrice===undefined) &&
    (key!=='threads_after_savings_chaos' || threadTotal || !rows.some(r=>r.kind==='thread'))).map(([k,v])=>[k,entered(v)]))
  const added = mapPrice === undefined ? undefined : mapPrice === '' ? 0 : entered(mapPrice)
  if (added !== undefined) delete ordinary.map_and_rolling_chaos
  const base = previewRunCosts(run, ordinary, added, allowChisel)
  const edits:ItemEdit[] = rows.filter(row => items[row.key] && (row.kind === 'thread' ? !threadTotal : added!==undefined))
    .map(row=>({key:row.key,quantity:entered(items[row.key].quantity ?? row.quantity),price:entered(items[row.key].price ?? row.price)}))
  const changedItems = priceChanges(rows,edits)
  const split = run.cost_split!
  const totals:Record<string,number> = { ...ordinary }
  totals.map_and_rolling_chaos = base.correction.map_and_rolling_chaos ?? split.map_and_rolling_chaos
  totals.threads_after_savings_chaos = base.correction.threads_after_savings_chaos ?? split.threads_after_savings_chaos
  for (const row of changedItems) totals[row.kind==='thread'?'threads_after_savings_chaos':'map_and_rolling_chaos'] += row.after-row.before
  if (Object.values(totals).some(v=>v>1e12)) throw Error('The corrected cost exceeds the maximum run total.')
  const preview = previewRunCosts(run,totals,undefined,allowChisel)
  const correction:RunCorrection = {...base.correction}
  if (changedItems.length) correction.item_costs = changedItems.map(r=>({key:r.key,quantity:r.correctedQuantity,price:r.correctedPrice}))
  return {...preview,correction,totals,changedItems,added:(added ?? 0)*run.observed.map_count!,changed:base.changed || changedItems.length>0,run}
}
