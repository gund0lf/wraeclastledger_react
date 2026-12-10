import { isStashSearch } from './rareRegexes'
export interface StrategyRevision { strategy_id: string; revision: number }
export interface StrategyFields { title?: string; tags?: string[]; notes?: string; potential_regex?: string | null; keeper_regex?: string | null }
export interface RunCorrection {
  ordinal: number
  chisel_price?: number
  chisel_prices?: Array<{name: string; price: number}>
  map_and_rolling_chaos?: number
  threads_after_savings_chaos?: number
  item_costs?: import('./runCostItems.mjs').ItemEdit[]
  enchant_prices?: Array<{ id: string; amount: number }>
}
export type StrategyEdit =
  | { kind: 'edit_strategy_details'; intent: StrategyRevision & { fields: StrategyFields } }
  | { kind: 'correct_run_costs'; intent: StrategyRevision & { runs: RunCorrection[] } }
  | { kind: 'author_remove'; intent: StrategyRevision }

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function allows(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key))
}
export function validStrategyTitle(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 80 && value.trim() === value &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(value)
}

function clean(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && value.trim() === value &&
    !/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]|\p{Cs}/u.test(value)
}
function amount(value: unknown, maximum: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum
}
function validRun(row: unknown): row is RunCorrection {
  if (!object(row) || !Number.isInteger(row.ordinal) || Number(row.ordinal) < 1 || Number(row.ordinal) > 100 ||
    Object.keys(row).length < 2 || !allows(row, ['ordinal','chisel_prices','chisel_price','map_and_rolling_chaos','threads_after_savings_chaos','enchant_prices','item_costs'])) return false
  for (const key of ['map_and_rolling_chaos', 'threads_after_savings_chaos'])
    if (key in row && !amount(row[key], 1e12)) return false
  if ('chisel_price' in row && !amount(row.chisel_price,1e9)) return false
  if ('chisel_prices' in row) {
    const prices = row.chisel_prices
    if ('chisel_price' in row || !Array.isArray(prices) || !prices.length || prices.length > 16 ||
        !prices.every(e => object(e) && allows(e,['name','price']) && typeof e.name === 'string' &&
          /^[A-Za-z][A-Za-z '-]{0,64}$/.test(e.name) && amount(e.price,1e9)) ||
        new Set(prices.map(e=>e.name)).size !== prices.length) return false
  }
  if ('item_costs' in row) {
    const edits = row.item_costs
    if (!Array.isArray(edits) || edits.length === 0 || edits.length > 64 ||
        !edits.every(e => object(e) && allows(e,['key','quantity','price']) &&
          typeof e.key === 'string' && /^(?:thread-[1-8]|deli-[a-z-]{1,48}|setup-orb|astrolabe)$/.test(e.key) &&
          !(e.key.startsWith('thread-') && 'threads_after_savings_chaos' in row) &&
          Number.isInteger(e.quantity) && amount(e.quantity,2147483647) && amount(e.price,1e9)) ||
        new Set(edits.map(e=>e.key)).size !== edits.length) return false
  }
  if (!('enchant_prices' in row)) return true
  const prices = row.enchant_prices
  return Array.isArray(prices) && prices.length > 0 && prices.length <= 13 && prices.every(p =>
    object(p) && allows(p, ['id','amount']) && typeof p.id === 'string' &&
    /^(?:divine-vessel|royal-visage|allflame-ember-of-[a-z-]{1,40})$/.test(p.id) && amount(p.amount, 1e9)) &&
    new Set(prices.map(p => p.id)).size === prices.length
}

export function validStrategyEdit(v: unknown): v is StrategyEdit {
  if (!object(v) || !allows(v, ['kind','intent']) || !object(v.intent)) return false
  const i = v.intent
  if (typeof i.strategy_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(i.strategy_id) ||
    !Number.isInteger(i.revision) || Number(i.revision) < 1 || Number(i.revision) >= 2147483647) return false
  if (v.kind === 'author_remove') return allows(i, ['strategy_id','revision'])
  if (v.kind === 'correct_run_costs') return allows(i, ['strategy_id','revision','runs']) && Array.isArray(i.runs) &&
    i.runs.length > 0 && i.runs.length <= 100 && i.runs.every(validRun) &&
    new Set(i.runs.map(r => r.ordinal)).size === i.runs.length
  if (v.kind !== 'edit_strategy_details' || !allows(i, ['strategy_id','revision','fields']) || !object(i.fields)) return false
  const f = i.fields
  return Object.keys(f).length > 0 && allows(f, ['title','tags','notes','potential_regex','keeper_regex']) &&
    ['potential_regex','keeper_regex'].every(key => !(key in f) || f[key] === null || isStashSearch(f[key])) &&
    (!('title' in f) || validStrategyTitle(f.title)) &&
    (!('notes' in f) || clean(f.notes, 4000)) &&
    (!('tags' in f) || Array.isArray(f.tags) && f.tags.length <= 24 && new Set(f.tags).size === f.tags.length &&
      f.tags.every(tag => clean(tag, 48) && /^[a-z0-9][a-z0-9-]*$/.test(tag)))
}

// Opaque UUIDs and SHA-256 digests are fixed width on this wire format.
export function editRequestBytes(edit: StrategyEdit) {
  return new TextEncoder().encode(JSON.stringify({ schema_version: 1, installation_id: '0'.repeat(36),
    client_request_id: '0'.repeat(36), reader_secret_hash: '0'.repeat(64), payload_sha256: '0'.repeat(64), ...edit })).byteLength
}
