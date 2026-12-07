export interface RareMapPreset {
  name: string
  side: 'Prefix' | 'Suffix'
  selected: string[]
  chisel: string
}

export function readRareMapPresets(value: unknown): RareMapPreset[] {
  if (!Array.isArray(value)) return []
  const names = new Set<string>()
  return value.filter((p): p is RareMapPreset => {
    if (!p || typeof p.name !== 'string' || !p.name.trim() || names.has(p.name) ||
      (p.side !== 'Prefix' && p.side !== 'Suffix') || typeof p.chisel !== 'string' ||
      !Array.isArray(p.selected) || !p.selected.every((id: unknown) => typeof id === 'string')) return false
    names.add(p.name)
    return true
  })
}
