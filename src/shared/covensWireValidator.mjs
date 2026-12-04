// Wire validation mirrors the API and bot. IDs come from the bundled game data.
import { BUNDLED_MANIFEST as manifest } from './gameData/manifest';
const rules = manifest.leagueRules.Covens;
const catalogue = {
  tree: rules.atlasTreeVersion, slots: rules.threadSlots, cap: rules.threadCap,
  threads: manifest.threads.map(item => item.id), embers: manifest.embers.map(item => item.id),
  orbs: manifest.deliriumOrbs.filter(item => item.status === 'active').map(item => item.id),
  choices: Object.fromEntries(Object.entries(manifest.atlasTrees[rules.atlasTreeVersion].choices)
    .map(([node, entry]) => [node, entry.options.map(option => Number(option.id))])),
};
const families = ['mirage', 'beyond', 'sentinel', 'wildwood', 'delirium'];
const rollTypes = { beyond: ['beidat','ktash','ghorr'], sentinel: ['pandemonium','apex','stalker'] };
function validRollCounts(rolls, confirmed) {
  if (!rolls || typeof rolls !== 'object' || Array.isArray(rolls)) return false;
  const entries = Object.entries(rolls);
  return entries.length > 0 && entries.every(([family, group]) => {
    if (!Object.hasOwn(rollTypes, family) || !shape(group, ['covered','counts'])) return false;
    const ids = rollTypes[family];
    return int(group.covered, confirmed[family]) && group.covered > 0 && shape(group.counts, ids)
      && ids.every(id => int(group.counts[id], group.covered))
      && ids.reduce((sum, id) => sum + group.counts[id], 0) >= group.covered;
  });
}
const rewards = ['armour','blight items','currency','divination cards','essences','fragments','gems','harbinger','incubators','jewellery','labyrinth items','map items','threads','unique items','weapons','fossils','scarabs'];
const int = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const shape = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const unique = (rows, get) => new Set(rows.map(get)).size === rows.length;
const pair = v => Array.isArray(v) && v.length === 2;
function price(v) {
  return v === null || (shape(v,['unit','amount']) && ['chaos','divine'].includes(v.unit)
    && Number.isFinite(v.amount) && v.amount >= 0 && v.amount <= 1e9);
}
function observed(v,maps) {
  return v === null || (shape(v,['sum','count']) && int(v.count,maps) && v.count > 0
    && int(v.sum,100000 * v.count));
}
function validPairs(rows, levels, rewardCounts) {
  if (!Array.isArray(rows) || rows.length > 101 * rewards.length) return false;
  const remainingLevels = new Map(levels);
  const remainingRewards = new Map(rewardCounts);
  const seen = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3) return false;
    const [level, reward, count] = row;
    if (!remainingLevels.has(level) || !remainingRewards.has(reward) || !int(count, remainingLevels.get(level))
        || count < 1 || count > remainingRewards.get(reward)) return false;
    const key = level + ':' + reward;
    if (seen.has(key)) return false;
    seen.add(key);
    remainingLevels.set(level, remainingLevels.get(level) - count);
    remainingRewards.set(reward, remainingRewards.get(reward) - count);
  }
  return [...remainingRewards.values()].every(count => count === 0);
}

function observations(v,maps) {
  if (v === null) return true;
  if (!shape(v, Object.hasOwn(v,'pairs') ? ['resolution','levels','rewards','pairs'] : ['resolution','levels','rewards']) || !['exact','bands'].includes(v.resolution)
    || !Array.isArray(v.levels) || v.levels.length < 1 || v.levels.length > (v.resolution === 'exact' ? 101 : 11)
    || !v.levels.every(p => pair(p) && int(p[0],100) && (v.resolution === 'exact' || p[0] % 10 === 0)
      && int(p[1],maps) && p[1] > 0) || !unique(v.levels,p => p[0])) return false;
  const samples = v.levels.reduce((n,p) => n + p[1],0);
  // Bands are recorded by upper endpoint: 0, 1–10, 11–20, ... 91–100.
  return samples <= maps && Array.isArray(v.rewards) && v.rewards.length <= rewards.length
    && v.rewards.every(p => pair(p) && rewards.includes(p[0]) && int(p[1],samples) && p[1]>0)
    && unique(v.rewards,p => p[0]) && v.rewards.reduce((n,p) => n+p[1],0) <= samples
    && (!Object.hasOwn(v,'pairs') || validPairs(v.pairs, v.levels, v.rewards));
}

function validBaseFields(v,maps) {
  if (!int(maps,100000) || !shape(v,['version','atlas_drops','more_threads','threads','ember','atlas','orbs','delirium','encounters'])
    || v.version !== 1 || !observed(v.atlas_drops,maps) || !observed(v.more_threads,maps)) return false;
  if (v.threads !== null && (!Array.isArray(v.threads) || v.threads.length > catalogue.slots
    || !v.threads.every(r => shape(r,['slot','id','paid','granted','paused','price_each'])
      && int(r.slot,catalogue.slots) && r.slot>0 && catalogue.threads.includes(r.id)
      && int(r.paid,catalogue.cap) && int(r.granted,catalogue.cap)
      && typeof r.paused === 'boolean' && price(r.price_each)) || !unique(v.threads,r => r.slot))) return false;
  if (v.ember !== null && (!shape(v.ember,['id','price_each']) || !catalogue.embers.includes(v.ember.id) || !price(v.ember.price_each))) return false;
  if (v.atlas !== null && (!shape(v.atlas,['version','choices']) || v.atlas.version !== catalogue.tree
    || !Array.isArray(v.atlas.choices) || v.atlas.choices.length > Object.keys(catalogue.choices).length
    || !v.atlas.choices.every(r => shape(r,['node','option']) && int(r.node,65535) && Object.hasOwn(catalogue.choices,r.node)
      && (r.option === null || catalogue.choices[r.node].includes(r.option))) || !unique(v.atlas.choices,r => r.node))) return false;
  if (v.orbs !== null && (!Array.isArray(v.orbs) || v.orbs.length > catalogue.orbs.length
    || !v.orbs.every(r => shape(r,['id','used','price_each']) && catalogue.orbs.includes(r.id) && int(r.used,1e7)
      && price(r.price_each)) || !unique(v.orbs,r => r.id))) return false;
  if (!observations(v.delirium,maps)) return false;
  const c = v.encounters;
  return c === null || (shape(c,c && Object.hasOwn(c,'rolls') ? ['readable','unknown','confirmed','rolls'] : ['readable','unknown','confirmed']) && int(c.readable,maps) && int(c.unknown,maps)
    && c.readable+c.unknown === maps && shape(c.confirmed,families) && families.every(f => int(c.confirmed[f],c.readable))
    && (!Object.hasOwn(c,'rolls') || validRollCounts(c.rolls,c.confirmed)));
}

function validEnchantUsage(fields, maps) {
  const rows = fields.enchants;
  if (!Array.isArray(rows) || !rows.length || rows.length > catalogue.embers.length + 2
      || !rows.every(row => shape(row, ['id','used','price_each']) && int(row.used, maps) && row.used > 0
        && price(row.price_each) && (catalogue.embers.includes(row.id) || ['divine-vessel','royal-visage'].includes(row.id)))
      || !unique(rows, row => row.id)) return false;
  const itemized = rows.some(row => catalogue.embers.includes(row.id));
  const mirror = fields.ember;
  if (itemized) {
    if (fields.ember_used !== undefined || (mirror && fields.primary_enchant !== undefined)) return false;
    const applied = mirror && rows.find(row => row.id === mirror.id);
    if (applied && (applied.price_each?.unit !== mirror.price_each?.unit
        || applied.price_each?.amount !== mirror.price_each?.amount)) return false;
  }
  const uses = rows.reduce((sum, row) => sum + row.used, 0);
  return uses + (!itemized && mirror ? fields.ember_used ?? maps : 0) <= maps
    && (fields.deified_maps === undefined || fields.deified_maps === rows.find(row => row.id === 'divine-vessel')?.used);
}

function validPurchase(p) {
  return shape(p, ['bought','total_paid_chaos']) && int(p.bought, 1e7)
    && (p.bought === 0 ? p.total_paid_chaos === 0 : p.total_paid_chaos === null
      || (Number.isFinite(p.total_paid_chaos) && p.total_paid_chaos >= 0 && p.total_paid_chaos <= 1e15));
}
export function validCovens(value, maps) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { originator_purchase, map_stats, completion_objectives, deified_maps, enchants: _enchants, ember_used, primary_enchant, ...wire } = value;
  return (!Object.hasOwn(value, 'originator_purchase') || validPurchase(originator_purchase))
    && (!Object.hasOwn(value, 'completion_objectives') || int(completion_objectives, 100))
    && (!Object.hasOwn(value, 'deified_maps') || int(deified_maps, maps) && deified_maps > 0)
    && (!Object.hasOwn(value, 'primary_enchant') || primary_enchant === null || ['divine-vessel','royal-visage','none'].includes(primary_enchant))
    && (!Object.hasOwn(value, 'ember_used') || wire.ember != null && int(ember_used, maps))
    && (!Object.hasOwn(value, 'enchants') || validEnchantUsage(value, maps))
    && (!Object.hasOwn(value, 'map_stats') || (shape(map_stats, ['rarity','pack','currency','more_maps','div_cards'])
      && Object.values(map_stats).every(metric => observed(metric, maps))))
    && validBaseFields(wire, maps);
}
export { validCovens as validRunCovens };
