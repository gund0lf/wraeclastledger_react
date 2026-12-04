import type { MapData, SessionSettings } from '../types';
import { familyRolls, type RollCounts } from '../../../shared/encounterRolls';
import { isDeifiedMap } from './mapParser';
import { summarizeCovensRewards } from './covensObservations';
import { getAtlasCompletionBonus, getManifest } from './gameData';
import { recordedAtlasChoices } from './atlasShareReview';
import { enchantInvestment, isEmber } from './mapEnchants';
import { deviceInvestment } from './profit';
import { summarizeConfirmedEncounters } from './runStatistics';
import { summarizeObservedDelirium } from './deliriumMetadata';
import { validCovens, type CovensWire } from '../../../shared/covensWireValidator.mjs';

const price = (amount: number | null) => amount === null ? null : { unit: 'chaos' as const, amount };

export function buildCovensShare(settings: SessionSettings, maps: readonly MapData[], reviewedAtlas?: CovensWire['atlas']): CovensWire | null {
  const manifest = getManifest();
  const rules = manifest.leagueRules?.[settings.leagueName];
  if (!rules?.threadSlots || manifest.patchVersion !== '3.30') return null;
  if (!settings.deliriumOrbSpend && settings.advDeliOrbType && settings.advDeliOrbQtyPerMap > 0)
    throw new Error('This session’s Delirium Orb cost was saved as an estimate per map. To share it, use Duplicate as new in Sessions. On the copy, open Investment → Advanced Costs → Delirium Orbs, clear Orb Type and enter the orbs you actually used. The original keeps its estimate.');
  const findId = (items: readonly { name: string; id: string }[] | undefined, name: string) => {
    const item = items?.find(row => row.name === name);
    if (!item) throw new Error('A configured item is missing from the sharing catalogue.');
    return item.id;
  };
  const device = deviceInvestment(settings);
  const attributed = device.activeSlots.reduce((sum, slot) => sum + (slot?.name ? slot.granted ?? 0 : 0), 0);
  if (device.effective - device.paid > attributed)
    throw new Error('Enter the granted Threads by type in Investment before sharing this Atlas setup.');
  const delirium = summarizeObservedDelirium(maps);
  // The wire counts maps, so a map with several reward tracks has no single reward.
  const pairCounts = new Map<string, [number, string, number]>();
  let completePairs = true;
  for (const { deliriousPct, deliriumRewardTypes } of maps) {
    if (deliriousPct == null || !Number.isInteger(deliriousPct) || deliriousPct < 0 || deliriousPct > 100) continue;
    const tracks = (deliriumRewardTypes ?? []).map(t => t.trim().toLowerCase()).filter(Boolean);
    if (tracks.length > 1) completePairs = false;
    if (tracks.length !== 1) continue;
    const reward = tracks[0];
    const key = deliriousPct + ':' + reward;
    const existing = pairCounts.get(key);
    if (existing) existing[2]++;
    else pairCounts.set(key, [deliriousPct, reward, 1]);
  }
  const { readable, counts } = summarizeConfirmedEncounters(maps);
  const rolls: RollCounts = {};
  for (const map of maps) {
    if (!Array.isArray(map.encounterRolls)) continue;
    for (const family of ['beyond', 'sentinel'] as const) {
      if (!map.confirmedEncounters?.includes(family)) continue;
      const ids = familyRolls[family].filter(id => map.encounterRolls!.includes(id));
      if (!ids.length) continue;
      const group = rolls[family] ??= { covered: 0, counts: Object.fromEntries(familyRolls[family].map(id => [id, 0])) };
      group.covered++;
      for (const id of ids) group.counts[id]++;
    }
  }
  const deifiedMaps = maps.filter(isDeifiedMap).length;
  const investment = enchantInvestment(settings, maps, maps.length);
  if (investment.overallocated) throw new Error('Enchant usage exceeds the number of maps.');
  const enchantId = (name: string) => name === 'Divine Vessel' ? 'divine-vessel' as const : 'royal-visage' as const;
  const primary = investment.primary;
  const primaryId = primary ? (isEmber(primary) ? undefined : enchantId(primary))
    : settings.mapEnchants?.explicitNone ? 'none' : undefined;
  const emberRows = investment.rows.filter(row => isEmber(row.name) && (row.used > 0 || row.name === primary));
  const itemized = emberRows.length > 1;
  const ember = itemized ? emberRows.find(row => row.name === primary) : emberRows[0];
  const enchants = investment.rows.filter(row => row.used > 0 && (itemized || !isEmber(row.name)))
    .map(row => ({ id: isEmber(row.name) ? findId(manifest.embers, row.name) : enchantId(row.name),
      used: row.used, price_each: price(row.price) }));
  const bought = settings.advOriginatorExalt ?? 0;
  const paid = settings.advOriginatorExaltPrice ?? 0;
  const quoted = paid > 0 || settings.freeInvestmentPrices?.includes('advOriginatorExaltPrice');
  const data: CovensWire = {
    ...(bought || !paid ? { originator_purchase: { bought, total_paid_chaos: bought && !quoted ? null : paid } } : {}),
    version: 1, ...summarizeCovensRewards(maps),
    ...(enchants.length ? { enchants } : {}),
    ...(primaryId ? { primary_enchant: primaryId } : !primary && (ember || itemized) ? { primary_enchant: null } : {}),
    ...(!itemized && ember && ember.used !== maps.length ? { ember_used: ember.used } : {}),
    ...(deifiedMaps > 0 && deifiedMaps === enchants.find(row => row.id === 'divine-vessel')?.used ? { deified_maps: deifiedMaps } : {}),
    ...(settings.atlasBonus ? { completion_objectives: getAtlasCompletionBonus().objectives } : {}),
    threads: settings.threadSlots?.flatMap((slot, i) => slot?.name ? [{
      slot: i+1, id: findId(manifest.threads, slot.name), paid: slot.count, granted: device.oneType && i === 0 ? device.atlasGrant : slot.granted ?? 0,
      paused: Boolean(slot.paused || (device.oneType && i > 0)), price_each: price(slot.free ? 0 : slot.price || null),
    }] : []) ?? null,
    ember: ember ? {id: findId(manifest.embers,ember.name), price_each: price(ember.price)} : null,
    atlas: reviewedAtlas === undefined ? recordedAtlasChoices(settings) : reviewedAtlas,
    orbs: settings.deliriumOrbSpend?.map(row => ({id: findId(manifest.deliriumOrbs,row.type), used: row.count, price_each: price(row.priceEach)})) ?? null,
    delirium: delirium ? {resolution:'exact', levels: delirium.levelCounts.map(v => [v.percentage,v.count]),
      rewards: delirium.rewardCounts.map(v => [v.name.toLowerCase(),v.count]), ...(completePairs && pairCounts.size ? { pairs: [...pairCounts.values()] } : {})} : null,
    encounters: { readable, unknown: maps.length-readable, confirmed: counts, ...(Object.keys(rolls).length && { rolls }) },
  };
  if (!validCovens(data, maps.length)) throw new Error('The captured setup exceeds the supported Covens sharing format.');
  return data;
}
