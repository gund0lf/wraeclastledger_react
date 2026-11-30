import type { MapData } from '../types';
import type { CovensWire } from '../../../shared/covensWireValidator.mjs';

const zeroLine = {
  rarity: /^Item Rarity:\s*\+0%/m,
  packSize: /^Monster Pack Size:\s*\+0%/m,
  moreCurrency: /^More Currency:\s*\+0%/m,
  moreMaps: /^More Maps:\s*\+0%/m,
  moreDivCards: /^More Divination Cards:\s*\+0%/m,
};
type Key = keyof typeof zeroLine | 'atlasDrops' | 'moreThreads';
type Copy = Partial<Pick<MapData, Key | 'rawText' | 'quantity' | 'moreScarabs' | 'explicitModCount' | 'isUnidentified'>>;

export function isHistoricalRewardMap(map: Copy) {
  return map.atlasDrops === undefined && map.moreThreads === undefined &&
    ((map.quantity ?? 0) > 0 || (map.moreScarabs ?? 0) > 0 || /^Item Quantity:/m.test(map.rawText ?? ''));
}

export function copiedReward(map: Copy, key: Key): number | undefined {
  const value = map[key];
  const readable = map.explicitModCount != null && !map.isUnidentified;
  if (key === 'atlasDrops' || key === 'moreThreads') {
    if (value !== undefined) return value;
    if (key === 'moreThreads' && readable && map.atlasDrops !== undefined) return 0;
    // A complete normal map has no explicit reward affixes. Older saves retain the copy.
    const raw = map.rawText ?? '';
    if (readable && map.explicitModCount === 0 && /^Rarity: Normal\s*$/m.test(raw) &&
        /^Travel to a Map\b/m.test(raw) && !isHistoricalRewardMap(map)) return 0;
    return undefined;
  }
  if (value === 0 && !readable && !zeroLine[key].test(map.rawText ?? '')) return undefined;
  if (value == null && readable && map.atlasDrops !== undefined &&
      (key === 'moreCurrency' || key === 'moreMaps' || key === 'moreDivCards')) return 0;
  return value;
}

export function summarizeCovensRewards(maps: readonly Copy[]) {
  const sample = maps.filter(map => !isHistoricalRewardMap(map));
  const observe = (key: Key) => {
    let sum = 0, count = 0;
    for (const map of sample) {
      const value = copiedReward(map, key);
      if (value === undefined) continue;
      sum += value;
      count++;
    }
    return count ? { sum, count } : null;
  };
  return {
    atlas_drops: observe('atlasDrops'), more_threads: observe('moreThreads'),
    map_stats: { rarity: observe('rarity'), pack: observe('packSize'), currency: observe('moreCurrency'),
      more_maps: observe('moreMaps'), div_cards: observe('moreDivCards') },
  };
}

export function observedMean(metric: CovensWire['atlas_drops']) {
  return metric ? metric.sum / metric.count : null;
}
