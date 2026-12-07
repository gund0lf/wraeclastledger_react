export type RareRegexes = Partial<Record<'potential' | 'keeper', string>>
export function isStashSearch(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 250 &&
    /^[\x20-\x7e]+$/.test(value)
}
export function isRareRegexes(value: unknown): value is RareRegexes {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, search]) => (key === 'potential' || key === 'keeper') && isStashSearch(search))
}
