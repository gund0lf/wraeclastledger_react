import { expect, it } from 'vitest';
import { buildCovensShare } from './covensShare';
import { parseMapClipboard } from './mapParser';
import { DEFAULT_SETTINGS } from '../store/useSessionStore';
import { buildAtlasStatsSyncPatch } from './atlasStatsSync';
import { covensProjectionTiles } from './covensProjections';
import { copiedReward, summarizeCovensRewards } from './covensObservations';

it('shares one Divine Vessel observation for each copied map carrying the enchant', () => {
  const map = (rarity: string, enchant = '') => parseMapClipboard(['Item Class: Maps', 'Rarity: ' + rarity,
    ...(rarity === 'Rare' ? ['Forgotten Crossing'] : []), 'Map (Tier 13)', '--------', 'Item Level: 81',
    '--------', enchant, '--------', 'Travel to a Map of this tier or lower.'].join('\r\n'))!;
  const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens' };
  expect(buildCovensShare(settings, [map('Normal'), map('Rare', 'Deified')])).not.toHaveProperty('deified_maps');
  expect(buildCovensShare(settings, [map('Normal', 'Deified (enchant)'), map('Rare', 'Deified (enchant)'), map('Normal')]))
    .toHaveProperty('deified_maps', 2);
});

it('includes a normal map with chisel quality in both reward denominators', () => {
  const raw = ['Item Class: Maps', 'Rarity: Normal', 'Map (Tier 12)', '--------',
    'More Divination Cards: +25% (augmented)', 'Quality (Divination Cards): +10% (augmented)',
    '--------', 'Item Level: 80', '--------', 'Travel to a Map of this tier or lower.'].join('\n');
  const map = parseMapClipboard(raw)!;
  expect(map.explicitModCount).toBe(0);
  expect(map.quality).toBe(10);
  expect(summarizeCovensRewards([map, { atlasDrops: 80, moreThreads: 40 }])).toMatchObject({
    atlas_drops: { sum: 80, count: 2 }, more_threads: { sum: 40, count: 2 },
    map_stats: { div_cards: { sum: 25, count: 1 } },
  });
  const tree = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAABgAAQzIQBJgJ';
  const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens', atlasTreeUrl: tree,
    ...buildAtlasStatsSyncPatch([], tree, 'Covens', undefined, []) };
  const result = covensProjectionTiles(settings, [map]);
  expect(result.issues).toEqual([]);
  expect(result.tiles.atlasDrops).toEqual({ avg: 0, proj: 0, count: 1 });
  expect(result.tiles.moreThreads).toEqual({ avg: 0, proj: 0, count: 1 });
  for (const partial of [{ ...map, rawText: '' }, { ...map, isUnidentified: true },
    { ...map, quantity: 10 }, { ...map, rawText: raw.replace('Normal', 'Rare') }]) {
    expect(copiedReward(partial, 'atlasDrops')).toBeUndefined();
  }
});

