import type { SafeRun } from './safeStrategy'
export interface CostItem {
  key: string
  name: string
  kind: 'thread' | 'orb' | 'astrolabe'
  quantity: number
  price: number
  unit: 'chaos' | 'divine'
  multiplier: number
  limit: number
  perMap: boolean
  saving?: number
}
export interface ItemEdit {
  key: string
  quantity: number
  price: number
}
export function costItems(run: SafeRun, atlasSaving: number | null): CostItem[]
export function priceChanges(
  rows: CostItem[],
  edits: ItemEdit[]
): Array<
  CostItem & { correctedQuantity: number; correctedPrice: number; before: number; after: number }
>
