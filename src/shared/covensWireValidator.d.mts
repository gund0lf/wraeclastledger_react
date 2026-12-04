import type { CovensImport } from './covensImport'
type Price = { unit: 'chaos' | 'divine'; amount: number } | null
type Observation = { count: number; sum: number } | null
export interface CovensWire {
  version: 1
  threads: (NonNullable<CovensImport['threads']>[number] & { price_each: Price })[] | null
  ember: { id: string; price_each: Price } | null
  atlas: CovensImport['atlas']
  orbs: { id: string; used: number; price_each: Price }[] | null
  completion_objectives?: number
  originator_purchase?: { bought: number; total_paid_chaos: number | null }
  deified_maps?: number
  enchants?: { id: string; used: number; price_each: Price }[]
  ember_used?: number
  primary_enchant?: 'divine-vessel' | 'royal-visage' | 'none' | null
  map_stats?: Record<'rarity' | 'pack' | 'currency' | 'more_maps' | 'div_cards', Observation>
  atlas_drops: Observation
  more_threads: Observation
  delirium: {
    resolution: 'exact' | 'bands'
    levels: [number, number][]
    rewards: [string, number][]
    pairs?: [number, string, number][]
  } | null
  encounters: {
    rolls?: import('./encounterRolls').RollCounts
    readable: number
    unknown: number
    confirmed: Record<'mirage' | 'beyond' | 'sentinel' | 'wildwood' | 'delirium', number>
  } | null
}
export function validCovens(value: unknown, maps: number): value is CovensWire
export function validRunCovens(value: unknown, maps: number): value is CovensWire
