import { enchantName as covensItemName } from './covensCardCosts'

export type Change =
  | { field:'chisel_price'; name:string; maps:number; split:boolean; ordinal:number; before:number; after:number }
  | { field: 'notes' }
  | { field: 'title'; before: string; after: string }
  | { field: 'tags'; before: string[]; after: string[] }
  | { field: 'map_and_rolling_chaos' | 'threads_after_savings_chaos'; ordinal: number; before: number; after: number }
  | { field: 'enchant_price'; ordinal: number; before: number; after: number; enchant_id: string; used: number; unit: 'chaos' | 'divine' };

export interface HistoryEntry {
  revision: number;
  created_at: string;
  kind: 'metadata' | 'cost';
  changes: Change[];
  before_net_chaos?: number | null;
  after_net_chaos?: number | null;
}

export interface ChangeHistory {
  edited: boolean;
  corrected: boolean;
  entries: HistoryEntry[];
  next_before: number | null;
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const tags = (v: unknown) => Array.isArray(v) && v.every(tag => typeof tag === 'string');

function validChange(v: unknown, kind: string) {
  if (!record(v)) return false;
  if (kind === 'metadata') {
    if (v.field === 'notes') return Object.keys(v).length === 1;
    if (v.field === 'title') return typeof v.before === 'string' && typeof v.after === 'string';
    return v.field === 'tags' && tags(v.before) && tags(v.after);
  }
  if (!positive(v.ordinal) || !finite(v.before) || !finite(v.after) || v.before < 0 || v.after < 0) return false;
  if (v.field === 'chisel_price') return typeof v.name === 'string' && /^[A-Za-z][A-Za-z '-]{0,64}$/.test(v.name) && positive(v.maps) && typeof v.split === 'boolean';
  return v.field === 'map_and_rolling_chaos' || v.field === 'threads_after_savings_chaos' ||
    (v.field === 'enchant_price' && typeof v.enchant_id === 'string' && positive(v.used) &&
      (v.unit === 'chaos' || v.unit === 'divine'));
}

export function validateHistory(v: unknown, revision: number, before?: number): asserts v is ChangeHistory {
  if (!record(v) || typeof v.edited !== 'boolean' || typeof v.corrected !== 'boolean' ||
      !Array.isArray(v.entries) || v.entries.length > 20) throw Error('Invalid change history');
  let previous = before ?? revision + 1;
  for (const entry of v.entries) {
    if (!record(entry) || !positive(entry.revision) || entry.revision >= previous ||
        typeof entry.created_at !== 'string' || !Number.isFinite(Date.parse(entry.created_at)) ||
        (entry.kind !== 'cost' && entry.kind !== 'metadata') ||
        (entry.kind === 'cost' ? !v.corrected : !v.edited) ||
        !Array.isArray(entry.changes) || !entry.changes.length ||
        !entry.changes.every(change => validChange(change, String(entry.kind))) ||
        (entry.kind === 'cost' && ![entry.before_net_chaos, entry.after_net_chaos].every(n => n === null || finite(n))))
      throw Error('Invalid history entry');
    previous = entry.revision;
  }
  if (v.next_before !== null && (!v.entries.length || v.next_before !== previous)) throw Error('Invalid history cursor');
}

const amount = new Intl.NumberFormat('en', { maximumSignificantDigits: 15 });

export function displayCost(change: Extract<Change, { ordinal: number }>) {
  if (change.field === 'chisel_price') {
    const quantity = change.maps / (change.split ? 2 : 1);
    const delta = (change.after - change.before) * quantity;
    return { name:change.name+' chisel', before:amount.format(change.before)+'c', after:amount.format(change.after)+'c',
      detail:amount.format(change.maps)+(change.split ? ' split maps · half cost per map' : ' maps')+' · Investment '+(delta > 0 ? '+' : '')+amount.format(delta)+'c' };
  }
  const enchant = change.field === 'enchant_price';
  const unit = enchant && change.unit === 'divine' ? 'd' : 'c';
  const name = enchant ? covensItemName(change.enchant_id) :
    change.field === 'map_and_rolling_chaos' ? 'Map and rolling costs' : 'Thread cost after Atlas savings (whole run)';
  return { name, before: amount.format(change.before) + unit, after: amount.format(change.after) + unit };
}

export async function latestCorrection(page: ChangeHistory, older: (before: number) => Promise<ChangeHistory>) {
  for (;;) {
    const cost = page.entries.find(entry => entry.kind === 'cost');
    if (cost || page.next_before === null) return cost ?? null;
    page = await older(page.next_before);
  }
}
