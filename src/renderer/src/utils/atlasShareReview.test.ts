import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, useSessionStore } from '../store/useSessionStore';
import { encodeSessionPayload } from '../repository/sessionPayloadCodec';
import { parseMapClipboard } from './mapParser';
import type { AtlasStatsReadResult } from '../../../shared/atlasStats';
import { buildAtlasStatsSyncPatch } from './atlasStatsSync';
import { buildDiscordExport } from './discordExport';
import { parseDiscordExport } from './parseDiscordExport';
import { buildCovensShare } from './covensShare';
import { atlasChoiceRows, needsAtlasShareReview, reviewAtlasForShare } from './atlasShareReview';

const tree = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAABgAAAwIAYfNxdXF1AAA=';
const oldTree = tree.replace('AwIA', 'AgIA');
const stale = {
  ...DEFAULT_SETTINGS, leagueName: 'Covens', atlasTreeUrl: tree,
  ...buildAtlasStatsSyncPatch([], oldTree, 'Covens', undefined, [36870]),
  atlasDetectedTags: ['harvest'],
  atlasChoiceAnswers: { sourceUrl: oldTree, leagueName: 'Covens', effects: { '36870': '1' } },
};
const allocation = { groups: [], allocatedNodeIds: [36870], error: null };
it('flags allocated choices and identifies both sides of a conflict', () => {
  const url = 'https://atlas.wraeclastledger.com/?v=3.30.0-atlas&choices=712-17864#AAAABgAAAwIAAshxdXF1AAA=';
  const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens', atlasTreeUrl: url,
    ...buildAtlasStatsSyncPatch([], url, 'Covens', undefined, [712,36870], undefined, { '712': '17864' }) };
  expect(atlasChoiceRows(settings).map(r => [r.id, r.missing, r.differs])).toEqual([['712', false, false], ['36870', true, false]]);
  const [conflict] = atlasChoiceRows({ ...settings, atlasChoiceAnswers: { sourceUrl: url, leagueName: 'Covens', effects: { '712': '50999' } } });
  expect(conflict.differs).toBe(true);
  expect(conflict.saved).not.toBe(conflict.value);
  expect(conflict.conflictHint?.split('\n')).toEqual([conflict.name, `Saved: ${conflict.saved}`, `Tree: ${conflict.value}`]);
});
afterEach(() => vi.unstubAllGlobals());

it('reviews a changed, never-read or incomplete Covens tree, and skips a current tree or absent link', () => {
  expect(needsAtlasShareReview(stale)).toBe(true);
  expect(needsAtlasShareReview({ ...stale, atlasStatsRead: undefined })).toBe(true);
  expect(needsAtlasShareReview({ ...stale, ...buildAtlasStatsSyncPatch([], tree, 'Covens') })).toBe(true);
  expect(needsAtlasShareReview({ ...stale, atlasTreeUrl: '' })).toBe(false);
  expect(needsAtlasShareReview({ ...stale, atlasTreeUrl: 'https://pathofpathing.com/#short' })).toBe(true);
  expect(needsAtlasShareReview({ ...stale, leagueName: 'Allflame' })).toBe(false);
  expect(needsAtlasShareReview({ ...stale, ...buildAtlasStatsSyncPatch([], tree, 'Covens', undefined, []) })).toBe(false);
});

it('uses the verified allocation for the card multiplier and keeps recorded Thread spend', async () => {
  const settings = { ...stale, divinePrice: 100, baseMapCost: 10, smallNodesAllocated: 11, mountingModifiers: true,
    threadSlots: ['Abyss Thread', 'Breach Thread', 'Legion Thread'].map(name => ({ name, count: 1, price: 4 })) };
  const maps = Array.from({ length: 5 }, () => parseMapClipboard(['Item Class: Maps', 'Rarity: Rare', 'Sample',
    'Map (Tier 16)', '--------', 'Travel to a Map of this tier or lower by using this in a personal Map Device.'].join('\n'))!);
  const input = { settings, maps, lootItems: [], baselineTotal: 0, investmentNeutralization: 0 };
  vi.stubGlobal('window', { api: { readAtlasTreeStats: vi.fn().mockResolvedValue({ ...allocation, groups: [
    { title: 'Map Modifiers', stats: ['22% increased effect of Explicit Modifiers on your Maps',
      '2% increased effect of Explicit Modifiers on your Maps per Explicit Modifier',
      '5% increased effect of Explicit Modifiers on your Maps per different Thread used with Map',
      'Map Device has 20% chance not to consume Threads'] },
  ] }) } });
  const review = await reviewAtlasForShare(settings, maps, 'sync', new AbortController().signal);
  const before = parseDiscordExport(buildDiscordExport(input))!;
  const after = parseDiscordExport(buildDiscordExport({ ...input, verifiedAtlasRead: review!.read }))!;
  expect(before.multiplier).toBe(1.34);
  expect(after.multiplier).toBe(1.49);
  expect(after.perMapCost).toBe(before.perMapCost);
  expect(after.totalInvest).toBe(before.totalInvest);
  expect(after.netProfit).toBe(before.netProfit);
});

it('uses the normal reader for the current tree and keeps historical settings, evidence and spend intact', async () => {
  const readAtlasTreeStats = vi.fn().mockResolvedValue(allocation);
  vi.stubGlobal('window', { api: { readAtlasTreeStats } });
  const map = parseMapClipboard(['Item Class: Maps', 'Rarity: Rare', 'Fixture', 'Map (Tier 16)', '--------',
    'Atlas Drops: +45% (augmented)', '--------', '{ Rare-only Suffix Modifier "Encounter" }',
    'Area contains a Mirage', '--------', 'Travel to a Map of this tier or lower by using this in a personal Map Device.'].join('\n'))!;
  const saved = { ...useSessionStore.getInitialState(), maps: [map], sessionLifecycle: 'historical' as const,
    settings: { ...stale, deliriumOrbSpend: [{ type: 'Fine', count: 5, priceEach: 4 }] } };
  const before = JSON.stringify(encodeSessionPayload(saved));
  const historical = buildCovensShare(saved.settings, saved.maps);
  expect(historical).toMatchObject({ atlas: null, atlas_drops: { sum: 45, count: 1 },
    encounters: { confirmed: { mirage: 1 } }, orbs: [{ used: 5, price_each: { amount: 4 } }] });
  const review = await reviewAtlasForShare(saved.settings, saved.maps, 'sync', new AbortController().signal);
  expect(readAtlasTreeStats).toHaveBeenCalledWith(tree);
  expect(review?.atlas).toEqual({ version: '3.30.0-atlas', choices: [{ node: 36870, option: null }] });
  expect(review?.tags).toContain('mirage');
  expect(buildCovensShare(saved.settings, saved.maps, review!.atlas)).toEqual({ ...historical, atlas: review!.atlas });
  expect(JSON.stringify(encodeSessionPayload(saved))).toEqual(before);
  expect(buildCovensShare(saved.settings, saved.maps)).toEqual(historical);
});

it('preserves legacy choices locally and omits unverified selections from shares', async () => {
  vi.stubGlobal('window', { api: { readAtlasTreeStats: vi.fn().mockResolvedValue({ ...allocation, allocatedNodeIds: [712] }) } });
  const currentAnswer = { sourceUrl: tree, leagueName: 'Covens', effects: { '712': '50999' } };
  const review = await reviewAtlasForShare({ ...stale, atlasChoiceAnswers: currentAnswer }, [], 'sync', new AbortController().signal);
  expect(review?.atlas?.choices).toEqual([{ node: 712, option: null }]);
  expect(review?.tags).not.toContain('sentinel');
});

it('cancels an in-flight sync without a preview or a change to the session', async () => {
  let finish!: (result: AtlasStatsReadResult) => void;
  vi.stubGlobal('window', { api: { readAtlasTreeStats: () => new Promise(resolve => { finish = resolve; }) } });
  const before = structuredClone(stale);
  const cancel = new AbortController();
  const work = reviewAtlasForShare(stale, [], 'sync', cancel.signal);
  cancel.abort();
  finish(allocation);
  expect(await work).toBeUndefined();
  expect(stale).toEqual(before);
});

it.each([{ groups: null, error: 'Planner unavailable' }, { groups: [], error: null }])(
  'refuses a failed or incomplete sync before preview', async result => {
    vi.stubGlobal('window', { api: { readAtlasTreeStats: vi.fn().mockResolvedValue(result) } });
    const before = structuredClone(stale);
    await expect(reviewAtlasForShare(stale, [], 'sync', new AbortController().signal)).rejects.toThrow();
    expect(stale).toEqual(before);
  },
);

it('uses a hosted effect only for the share and reports conflicting recorded answers', async () => {
  const url = 'https://atlas.wraeclastledger.com/?v=3.30.0-atlas&choices=712-17864#AAAABgAAAwIAAshxdXF1AAA=';
  const settings = { ...stale, atlasTreeUrl: url };
  const before = JSON.stringify(settings);
  vi.stubGlobal('window', { api: { readAtlasTreeStats: vi.fn().mockResolvedValue({
    groups: [], error: null, allocatedNodeIds: [712], choiceEffects: { '712': '17864' },
  }) } });
  const review = await reviewAtlasForShare(settings, [], 'sync', new AbortController().signal);
  expect(review?.atlas?.choices).toEqual([{ node: 712, option: 17864 }]);
  expect(JSON.stringify(settings)).toBe(before);
  const conflict = { ...settings, atlasChoiceAnswers: { sourceUrl: url, leagueName: 'Covens', effects: { '712': '50999' } } };
  await expect(reviewAtlasForShare(conflict, [], 'sync', new AbortController().signal)).rejects.toThrow('saved Atlas choices differ');
  const repair = await reviewAtlasForShare(conflict, [], 'adopt', new AbortController().signal);
  expect(repair?.repairedAnswers?.effects).toEqual({ '712': '17864' });
  expect(repair?.atlas?.choices).toEqual([{ node: 712, option: 17864 }]);
});
