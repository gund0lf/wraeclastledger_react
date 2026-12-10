import { CHISEL_TYPES, QUALITY_STAT_EFFECTS } from './constants'

// Count each parsed map once. A quality bonus must identify one chisel unambiguously.
export function parsedChiselCounts(maps: readonly {quality?: number; qualityType?: string; rawText?: string}[]) {
  const counts = new Map<string, number>()
  for (const map of maps) {
    if (!map.quality || map.quality <= 0 || !map.qualityType) continue;
    const stat = QUALITY_STAT_EFFECTS[map.qualityType]?.statKey
    if (!stat) continue
    const matches = Object.entries(CHISEL_TYPES).filter(([,chisel]) => chisel.statKey === stat)
    if (matches.length !== 1) continue
    const name = matches[0][0]
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return Array.from(counts, ([name,maps]) => ({name,maps}))
}
