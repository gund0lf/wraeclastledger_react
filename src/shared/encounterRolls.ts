export const rollLabels = {
  beidat: 'Beidat', ktash: "K'Tash", ghorr: 'Ghorr',
  pandemonium: 'Pandemonium', apex: 'Apex', stalker: 'Stalker',
} as const

export type EncounterRoll = keyof typeof rollLabels
export const familyRolls = {
  beyond: ['beidat', 'ktash', 'ghorr'],
  sentinel: ['pandemonium', 'apex', 'stalker'],
} as const
export type RollFamily = keyof typeof familyRolls
export type RollCounts = Partial<Record<RollFamily, { covered: number; counts: Record<string, number> }>>

export function encounterRollDetail(samples: readonly (RollCounts | undefined)[], family: string) {
  if (family !== 'beyond' && family !== 'sentinel') return null
  const recorded = samples.flatMap(sample => sample?.[family] ?? [])
  if (!recorded.length) return null
  const covered = recorded.reduce((sum, group) => sum + group.covered, 0)
  const rows = familyRolls[family].map(id => ({
    label: rollLabels[id], maps: recorded.reduce((sum, group) => sum + group.counts[id], 0),
  }))
  return { covered, rows }
}
