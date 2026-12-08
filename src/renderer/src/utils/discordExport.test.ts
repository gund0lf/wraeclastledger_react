/**
 * discordExport.test.ts — locks the export wire format and proves parity (WP1).
 *
 * Three layers:
 *  1. The generated export's money lines match the hand-verified Sad fixture.
 *  2. Round-trip: buildDiscordExport -> parseDiscordExport recovers every field
 *     (this is the wire-format lock the bot + client import paths depend on).
 *  3. The REAL v1.0.62 export fixture still parses (regression artifact of the
 *     old buggy output — we assert the parser reads it, not that it is correct).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SessionSettings, LootItem } from '../types';
import { buildDiscordExport, prepareDiscordExport, formatDiscordExport, postedCardExport, ExportMapStats, type DiscordExportInput } from './discordExport';
import { lootSummaryWireLine } from './lootSummary';
import { compactPostedCardPreview } from './exportBudget';
import { parseDiscordExport } from './parseDiscordExport';
import { summarizeCovensRewards } from './covensObservations';
import { buildCovensShare } from './covensShare';
import { authoredRollupFromDiscordImport } from './evidenceIdentity';
import type { MapData } from '../types';
import { EXPORT_EMOJI } from './discordEmoji';
import { buildDiscordSharePayload, decodeDiscordSharePayload, discordClipboardText, discordPasteTarget } from './discordShareWire';
import { shareCopyPresentation, type ActiveDurableShareView } from '../../../shared/durableShare';
import type { StrategyTarget } from '../../../shared/strategyTarget';
import { postedSharePresentation } from './postedSharePresentation';

/* ------------------------------------------------------------------ */
/* Fixture (mirrors profit.test.ts — the hand-verified Sad session)    */
/* ------------------------------------------------------------------ */

const settings = (over: Partial<SessionSettings> = {}): SessionSettings => ({
  divinePrice: 500,
  chiselUsed: true, chiselType: 'Avarice', chiselPrice: 150,
  mapType: '6-mod', isSplitSession: false,
  multiplyingModifiersAllocated: true, fragmentCountOverride: 5, smallNodesAllocated: 16, mountingModifiers: true,
  baseMapCost: 1500, // (the legacy stored rollingCostPerMap:2120 field was removed in v16 — the builder derives the session total live)
  scarabs: [
    { name: 'Horned Scarab of Preservation', cost: 7 },
    { name: 'Horned Scarab of Bloodlines',   cost: 100 },
    { name: 'Breach Scarab of Instability',  cost: 5 },
    { name: 'Cartography Scarab of Risk',    cost: 70 },
    { name: 'Scarab of Wisps',               cost: 20 },
  ],
  atlasBonus: false,
  leagueName: 'Ancestors', atlasDetectedTags: [],
  advChaos: 750,
  advExalt: 500, advExaltPrice: 700,
  advScour: 500, advScourPrice: 100,
  advAlch: 500, advAlchPrice: 100,
  advDeliOrbType: 'Fine', advDeliOrbQtyPerMap: 4, advDeliOrbPriceEach: 100,
  advSplitPrice: 0,
  advAstrolabeType: 'Grasping Astrolabe', advAstrolabePrice: 10, advAstrolabeCount: 7,
  advGemCount: 9, advGemBuyPrice: 5, advGemSellPrice: 385, advGemName: 'Enhance',
  regexExclusions: [],
  atlasTreeUrl: 'https://pathofpathing.com/?v=3.28.0-atlas-league#AAAABgAADAsAJMFG',
  atlasPoints: null, atlasPointsMax: null,
  updateTargetStrategyId: null, updateTargetStrategyName: null,
  evidenceTargetStrategyId: null, evidenceTargetStrategyName: null,
  evidenceTargetExpectedRevision: null, evidenceTargetSetupFingerprint: null,
  ...over,
});

const N = 38;
const maps: ExportMapStats[] = Array(N).fill(null).map(() => ({
  quantity: 83, rarity: 63, packSize: 45, moreCurrency: 117, moreScarabs: 5,
}));
const lootItems: LootItem[] = [
  { id: 'a', name: 'Divine Orb', tab: 'curr', quantity: '1', price: '', total: 198492.6, excluded: false },
  { id: 'b', name: 'Enhance Support - 4/0 corrupted', tab: 'gemy', quantity: '9', price: '', total: 3600, excluded: true },
];
const baselineTotal = 100000;

it('formats successive edits and the empty-notes preview from the same run', () => {
  const format = prepareDiscordExport({ maps, settings: settings(), lootItems, baselineTotal, investmentNeutralization: 0 });
  const first = { stratName: 'First', stratNotes: 'First notes', shareTags: ['breach'], sessionMinutes: 45 };
  const last = { ...first, stratName: 'Final', stratNotes: 'Final notes', sessionMinutes: 51 };
  const initial = parseDiscordExport(format(first))!;
  const edited = parseDiscordExport(format(last))!;
  expect(parseDiscordExport(format({ ...last, stratNotes: '' }))?.strategyNotes).toBe('');
  expect(initial.strategyName).toBe('First');
  expect(edited.strategyName).toBe('Final');
  expect(edited.strategyNotes).toBe('Final notes');
  expect(edited.sessionMinutes).toBe(51);
  expect(edited.netProfit).toBe(initial.netProfit);
  expect(edited.lootSummary).toEqual(initial.lootSummary);
});

const build = () => buildDiscordExport({
  maps, settings: settings(), lootItems, baselineTotal,
  investmentNeutralization: 0,
  shareTags: ['originator', 'breach', 'cartography', 'astrolabe-grasping'],
  isGroupPlay: false,
});

it.each([[1839, 'channel'], [1999, 'channel'], [2000, 'channel'], [2001, 'command'], [5999, 'command'], [6000, 'command'], [6001, 'too-long']])(
  'routes a prepared token of %i characters to %s', (length, expected) => {
    expect(discordPasteTarget('a'.repeat(Number(length)))).toBe(expected);
    const token = 'a'.repeat(Number(length));
    if (expected === 'too-long') {
      expect(() => discordClipboardText(token)).toThrow('6,000-character command limit');
    } else {
      expect(discordClipboardText(token)).toBe(expected === 'command' ? '/wledger-share payload:' + token : token);
    }
  });
it('previews the observed distribution and omits Atlas choices and unobserved Thread drops on a Covens card', () => {
  const raw = build();
  const parsed = parseDiscordExport(raw)!;
  const card = postedCardExport(raw, { ...parsed, covens: {
    version: 1, threads: [{ slot: 1, id: 'expedition-thread', paid: 6, granted: 0, paused: false, price_each: { unit: 'chaos', amount: 0.335 } }],
    ember: null, orbs: [{ id: 'deli-armoursmith', used: 1, price_each: { unit: 'chaos', amount: 7 } }], encounters: null,
    atlas_drops: { sum: 260, count: 5 }, more_threads: null,
    atlas: { version: '3.30.0-atlas', choices: [{ node: 712, option: 50999 }] },
    delirium: { resolution: 'exact', levels: Array.from({ length: 30 }, (_, i) => [5 + i, 1]), rewards: [['armour', 30]] },
  } });
  expect(card).toContain('**Atlas Drops:** 52%\n');
  expect(card).toContain('Expedition ×6 · 0.34c ea');
  expect(card).not.toContain('**Atlas choices:**');
  expect(card).not.toContain('**More Threads:**');
  expect(card).toContain("1 × Armoursmith's Delirium Orb @ 7c");
  expect(card).toContain('30 maps at 5–34% (distribution in Ledger)');
  expect(card).not.toContain('Avg Quant');
  expect(postedCardExport(raw, parsed)).toBe(raw);
});

it('keeps exact Covens means in evidence and rounds only the displayed card', () => {
  const session = settings({ leagueName: 'Covens', atlasBonus: true, scarabs: [], advDeliOrbType: '' });
  const copies = Array.from({length: 7}, (_, i) => ({
    rarity: i ? 100 : 101, packSize: i ? 60 : 57, moreCurrency: i ? 0 : 64,
    atlasDrops: 84, explicitModCount: 6, quantity: 0, moreScarabs: 0,
  })) as MapData[];
  const fields = buildCovensShare(session, copies, null)!;
  expect(fields.completion_objectives).toBe(100);
  expect(buildCovensShare({...session, atlasBonus: false}, copies, null)).not.toHaveProperty('completion_objectives');
  expect(fields.map_stats).toEqual({rarity:{sum:701,count:7},pack:{sum:417,count:7},currency:{sum:64,count:7},
    more_maps:{sum:0,count:7},div_cards:{sum:0,count:7}});
  expect(fields.more_threads).toEqual({ sum: 0, count: 7 });
  const raw = buildDiscordExport({ maps: copies, settings: session, lootItems: [], baselineTotal: 0,
    investmentNeutralization: 0, gameDataRevision: 7, gameDataPatchVersion: '3.30' });
  const parsed = { ...parseDiscordExport(raw)!, covens: fields };
  expect(parsed.avgCurr).toBe(9.1);
  const core = buildDiscordSharePayload(parsed);
  expect(decodeDiscordSharePayload(core)).toMatchObject({avgRarity:701/7,avgPack:417/7,avgCurr:64/7});
  expect(authoredRollupFromDiscordImport(parsed)).toMatchObject({avgRarity:701/7,avgPack:417/7,avgCurrency:64/7});
  expect(postedCardExport(raw, parsed)).toContain('**Avg Rarity:** 100.1% | **Avg Pack:** 59.6% | **Avg Currency:** 9.1%');
  expect(postedCardExport(raw, parsed)).toContain('**✓ Atlas completion**');
});

it('counts readable zeroes and preserves missing measurements independently by stat', () => {
  const partial = { atlasDrops: 17, packSize: 15, rarity: 0, moreCurrency: 0, moreMaps: 0, moreDivCards: 0 };
  const stats = summarizeCovensRewards([partial, {...partial, moreCurrency: 64}, {...partial, rawText: 'More Currency: +0%'},
    {quantity: 60, rarity: 100, moreCurrency: 50}]);
  expect(stats.map_stats).toEqual({rarity:null,pack:{sum:45,count:3},currency:{sum:64,count:2},more_maps:null,div_cards:null});
});

// Reuse the established export inputs, but freeze the complete output from the
// formatter before its extraction. Parser round-trips alone can miss a matching
// encoder/parser change; these expected UTF-8 bytes have no formatter dependency.
const wireRegressionBase: DiscordExportInput = {
  maps, settings: settings(), lootItems, baselineTotal, investmentNeutralization: 0,
};
it('shares the measured Atlas Drops average even when Regex trims an outlier', () => {
  const measured = [40, 40, 40, 40, 100].map(atlasDrops => ({ ...maps[0], atlasDrops }));
  const raw = buildDiscordExport({ ...wireRegressionBase, maps: measured, settings: settings({ leagueName: 'Covens' }) });
  expect(raw).not.toContain('Map observations: Atlas Drops 52% (5/5 maps)');
});
const wireRegressionCases: { name: string; input: DiscordExportInput }[] = [
  { name: 'preservation', input: { ...wireRegressionBase,
    shareTags: ['originator', 'breach', 'cartography', 'astrolabe-grasping'], isGroupPlay: false } },
  { name: 'optional-metadata', input: { ...wireRegressionBase,
    settings: settings({ atlasPoints: 112, atlasPointsMax: 138 }),
    stratName: '  Frozen strategy\n title  ', stratNotes: 'First point\nSecond point\r\nThird point',
    shareTags: ['regular', 'bestiary'], isGroupPlay: true, groupSize: 3, sessionMinutes: 245.5,
    gameDataRevision: 2, gameDataPatchVersion: ' 3.29 ', investmentNeutralization: 6448.1 } },
  { name: 'empty-run-no-optional-lines', input: { ...wireRegressionBase,
    maps: [], lootItems: [], baselineTotal: 0,
    settings: settings({ chiselType: '', scarabs: [], advDeliOrbType: '', advDeliOrbQtyPerMap: 0,
      advAstrolabeType: '', advGemCount: 0, atlasTreeUrl: '', leagueName: '',
      multiplyingModifiersAllocated: false, fragmentCountOverride: null, atlasPoints: 112, atlasPointsMax: null }),
    sessionMinutes: 0, gameDataRevision: 0, gameDataPatchVersion: '3.29' } },
  { name: 'configured-none-chisel', input: { ...wireRegressionBase,
    settings: settings({ chiselType: 'None', chiselPrice: 0 }) } },
  { name: 'legacy-party-without-size', input: { ...wireRegressionBase,
    isGroupPlay: true, groupSize: null } },
  { name: 'update', input: { ...wireRegressionBase,
    stratName: 'Testy strategy', stratNotes: 'some notes',
    updateStrategyId: 'be00f19f-b74c-4c4f-9a1c-ee54d2ffaabc' } },
  { name: 'evidence', input: { ...wireRegressionBase,
    evidence: { targetStrategyId: 'be00f19f-b74c-4c4f-9a1c-ee54d2ffaabc', expectedRevision: 7,
      runKey: `sha256-v1:${'a'.repeat(64)}`, runStartedAt: '2026-07-29T18:00:00.000Z',
      runEndedAt: '2026-07-29T18:30:00.000Z', setupFingerprint: `sha256-v1:${'b'.repeat(64)}` } } },
  { name: 'observed-modifiers', input: { ...wireRegressionBase,
    maps: [3, 4, 5, 6].map(explicitModCount => ({ quantity: 80, rarity: 50, packSize: 40,
      moreCurrency: 100, moreScarabs: 0, explicitModCount })),
    settings: settings({ multiplyingModifiersAllocated: false, fragmentCountOverride: null,
      smallNodesAllocated: 0, mountingModifiers: true, scarabs: [] }),
    lootItems: [], baselineTotal: 0 } },
  { name: 'observed-delirium', input: { ...wireRegressionBase,
    maps: Array.from({ length: 3 }, () => ({ quantity: 83, rarity: 63, packSize: 45,
      moreCurrency: 117, moreScarabs: 5, deliriousPct: 100,
      deliriumRewardTypes: ['Jewellery', 'Jewellery', 'Armour'] })),
    settings: settings({ baseMapCost: 250, advDeliOrbType: '', advDeliOrbQtyPerMap: 0, advDeliOrbPriceEach: 0 }) } },
  { name: 'structured-loot-and-manual-addition', input: {
    maps: [{ quantity: 80, rarity: 60, packSize: 40, moreCurrency: 100, moreScarabs: 0 }],
    settings: settings({ advGemCount: 0, advGemBuyPrice: 0, advGemSellPrice: 0, advGemName: '',
      baseMapCost: 0, scarabs: [], advChaos: 0, advExalt: 0, advScour: 0, advAlch: 0,
      advDeliOrbType: '', advDeliOrbQtyPerMap: 0, advAstrolabeType: '' }),
    baselineItems: [{ id: 'base-div', name: 'Divine Orb', tab: 'curr', quantity: '1', price: '100', total: 100, excluded: false }],
    lootItems: [{ id: 'return-div', name: 'Divine Orb', tab: 'curr', quantity: '3', price: '100', total: 300, excluded: false }],
    baselineTotal: 100, investmentNeutralization: 0,
    manualLootItems: [{ id: 'manual-blueprint', name: 'Unpriced Blueprint', quantity: 1,
      total: 75, category: 'League', note: 'Missing from WealthyExile' }],
  } },
];

describe.each(['preservation', 'evidence', 'update'])('Divine price on the %s share path', (name) => {
  const input = wireRegressionCases.find(entry => entry.name === name)!.input;
  it('produces no export or parseable card for an unset price', () => {
    const raw = buildDiscordExport({ ...input, settings: settings({ divinePrice: 0 }) });
    expect(raw).toBe('');
    expect(parseDiscordExport(raw)).toBeNull();
  });
  it('serializes the exact 200c session price', () => {
    const parsed = parseDiscordExport(buildDiscordExport({ ...input, settings: settings({ divinePrice: 200 }) }));
    expect(parsed?.divPrice).toBe(200);
    expect(decodeDiscordSharePayload(buildDiscordSharePayload(parsed!))?.divPrice).toBe(200);
  });
});

describe('Covens Delirium share compatibility', () => {
  it.each([6, 7, 11, 12, 101])('round-trips %i distinct levels through readable and compact exports', count => {
    const observations = Array.from({ length: count }, (_, i) => ({
      ...maps[0], deliriousPct: i, deliriumRewardTypes: ['Jewellery'],
    }));
    const parsed = parseDiscordExport(buildDiscordExport({
      maps: observations, settings: settings(), lootItems: [], baselineTotal: 0,
      investmentNeutralization: 0, stratNotes: 'Original note',
    }))!;
    const decoded = decodeDiscordSharePayload(buildDiscordSharePayload(parsed))!;
    expect(decoded.observedDelirium).toEqual(parsed.observedDelirium);
    expect(decoded.strategyNotes).toBe(parsed.strategyNotes);
    if (count <= 11) {
      expect(decoded.observedDelirium?.levelCounts).toHaveLength(count);
      expect(decoded.strategyNotes).toBe('Original note');
    } else {
      expect(decoded.observedDelirium).toBeNull();
      expect(decoded.strategyNotes).toBe('Original note');
    }
  });
});

describe('buildDiscordExport pre-refactor byte compatibility', () => {
  const golden = JSON.parse(readFileSync(fileURLToPath(new URL(
    './__fixtures__/discord-export-pre-refactor.json', import.meta.url)), 'utf8')) as {
      cases: { name: string; output: string }[];
    };

  it('has exactly one immutable expected output for every representative input', () => {
    expect(golden.cases.map(item => item.name)).toEqual(wireRegressionCases.map(item => item.name));
    expect(new Set(golden.cases.map(item => item.name)).size).toBe(wireRegressionCases.length);
  });

  it.each(wireRegressionCases)('$name preserves the export bytes for its evidence format', ({ name, input }) => {
    const expected = golden.cases.find(item => item.name === name);
    expect(expected).toBeDefined();
    let expectedOutput = expected!.output;
    if (name === 'optional-metadata') {
      const previous = 'First point Second point Third point';
      expect(parseDiscordExport(expectedOutput)?.strategyNotes).toBe(previous);
      const encoded = Buffer.from('First point\nSecond point\nThird point').toString('base64');
      expectedOutput = expectedOutput.replace('**Notes:** ' + previous, '**Notes (lines):** ' + encoded);
    }
    if (name === 'structured-loot-and-manual-addition') {
      const legacy = parseDiscordExport(expectedOutput)?.lootSummary;
      expect(legacy?.version).toBe(1);
      expect(legacy?.marketRevaluation).toBe(0);
      expectedOutput = expectedOutput.replace(lootSummaryWireLine(legacy!), lootSummaryWireLine({ ...legacy!, version: 2 }));
    }
    expect(Buffer.from(buildDiscordExport(input), 'utf8')).toEqual(Buffer.from(expectedOutput, 'utf8'));
  });
});

describe('exact posted presentation and current-session edits', () => {
  it('uses the existing byte formatting for every field in the export fixture', () => {
    const raw = build();
    expect(formatDiscordExport(parseDiscordExport(raw)!)).toBe(raw);
    const configuredNone = buildDiscordExport({ maps, settings: settings({ chiselType: 'None', chiselPrice: 0 }),
      lootItems, baselineTotal, investmentNeutralization: 0 });
    expect(configuredNone).toContain('**Chisel:** None (0c)');
  });

  it.each(['publication', 'evidence', 'replace'] as const)('%s: current map, loot, price and text edits change the copied draft, never its accepted preview', kind => {
    const id = '00000000-0000-4000-8000-000000000001';
    const registration = '00000000-0000-4000-8000-000000000002';
    const generation = '00000000-0000-4000-8000-000000000003';
    const input = { maps, settings: settings(), lootItems, baselineTotal, investmentNeutralization: 0,
      stratName: 'Original posted title', stratNotes: 'Original notes', shareTags: ['regular'], sessionMinutes: 22 };
    const parsed = parseDiscordExport(buildDiscordExport(input))!;
    const ordinaryCore = buildDiscordSharePayload(parsed);
    const operation = kind === 'publication' ? { kind, strategy_id: null, revision: null } : { kind, strategy_id: id, revision: 1 };
    const target: StrategyTarget | null = kind === 'publication' ? null : {
      version: 1, state: 'ready', operation: kind, id, title: 'Target', revision: 1,
      registrationId: registration, scope: 'current', generation, seed: null,
    };
    if (kind === 'replace') Object.assign(parsed, { operation: 'update', updateStrategyId: id });
    if (kind === 'evidence') Object.assign(parsed, { operation: 'evidence', evidenceTargetStrategyId: id,
      evidenceExpectedRevision: 1, evidenceRunKey: `sha256-v1:${'b'.repeat(64)}`,
      evidenceRunStartedAt: '2026-11-01T10:00:00.000Z', evidenceRunEndedAt: '2026-11-01T10:22:00.000Z',
      setupFingerprint: `sha256-v1:${'a'.repeat(64)}` });
    const core = buildDiscordSharePayload(parsed);
    const author = { name: 'Recorded author', registration_id: registration };
    const share: ActiveDurableShareView = { id, draftRevision: 1, copiedRevision: 1, core, author, operation,
      targetGeneration: target ? generation : null, status: 'ready', accepted: false, outcome: null, noticed: false };
    expect(shareCopyPresentation(share, ordinaryCore, author.name, target)).toEqual({ label: 'Copy again', pasteHint: true });
    const posted = postedSharePresentation({ core, author });
    for (const changed of [
      { ...input, maps: [...maps, { ...maps[0], quantity: 150 }] },
      { ...input, lootItems: lootItems.map(item => ({ ...item, total: item.total * 2 })) },
      { ...input, settings: settings({ divinePrice: 700, baseMapCost: 1600 }) },
      { ...input, stratName: 'Edited title', stratNotes: 'Edited notes' },
    ]) {
      const changedRaw = buildDiscordExport(changed);
      const changedCore = buildDiscordSharePayload(parseDiscordExport(changedRaw)!);
      expect(changedCore).not.toBe(ordinaryCore);
      expect(shareCopyPresentation(share, changedCore, author.name, target)).toEqual({ label: 'Copy updated share', pasteHint: false });
      // If the old clipboard is accepted while local edits exist, the locked
      // presentation keeps the old accepted fields and numbers together.
      expect(postedSharePresentation({ core, author })).toEqual(posted);
      expect(posted?.title).toBe('Original posted title');
      expect(posted?.preview).toContain('**Maps:** 38');
      expect(posted?.preview).toContain('**Divine Price:** 500c');
      expect(posted?.preview).not.toContain('Edited title');
    }
  });
});

/* ------------------------------------------------------------------ */

describe('buildDiscordExport — corrected money lines (Sad fixture parity)', () => {
  it('keeps accents and emoji in a single-line note through sharing and import', () => {
    const notes = 'Böse Karte 🎲 📋';
    const raw = buildDiscordExport({ maps, settings: settings(), lootItems, baselineTotal, investmentNeutralization: 0, stratNotes: notes });
    const parsed = parseDiscordExport(raw)!;
    expect(parsed.strategyNotes).toBe(notes);
    expect(decodeDiscordSharePayload(buildDiscordSharePayload(parsed))?.strategyNotes).toBe(notes);
    expect(parseDiscordExport(compactPostedCardPreview(postedCardExport(raw, parsed), null))?.strategyNotes).toBe(notes);
  });

  it('preserves paragraphs through the posted card without reading note text as fields', () => {
    const out = buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal,
      investmentNeutralization: 0,
      stratNotes: 'First point\n\r\n \n\nUpdate strategy: chapter two\n**Net Profit:** 999c 🎲',
    });
    const notes = 'First point\n\n \n\nUpdate strategy: chapter two\n**Net Profit:** 999c 🎲';
    const parsed = parseDiscordExport(out)!;
    expect(parsed.strategyNotes).toBe(notes);
    const preview = compactPostedCardPreview(postedCardExport(out, parsed), null);
    expect(preview).toContain('📋 **Notes:**\n> First point\n> \n> Update strategy: chapter two\n> **Net Profit:** 999c 🎲');
    expect(decodeDiscordSharePayload(buildDiscordSharePayload(parsed))?.strategyNotes).toBe(notes);
    expect(parseDiscordExport(preview)).toMatchObject({ strategyNotes: 'First point\n\nUpdate strategy: chapter two\n**Net Profit:** 999c 🎲', operation: 'share' });
  });

  it('round-trips optional game-data authoring provenance', () => {
    const out = buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal,
      investmentNeutralization: 0,
      gameDataRevision: 2,
      gameDataPatchVersion: '3.29',
    });
    expect(out).toContain('**Data:** r2/3.29');
    expect(parseDiscordExport(out)).toMatchObject({
      gameDataRevision: 2,
      gameDataPatchVersion: '3.29',
    });
  });

  it('emits Dashboard-parity figures, ignoring the stale stored rollingCostPerMap', () => {
    const out = build();
    // Per Map Cost is ALL-IN (totalInvest / maps = 80081 / 38) — one definition everywhere
    expect(out).toContain('**Per Map Cost:** 2107.4c | **Total Invest:** 80081.0c');
    expect(out).toContain('**Total Return:** 98537.6c | **Net Profit:** +18456.6c');
    expect(out).toContain('**Div / Map:** 0.971d | **Divine Price:** 500c');
    expect(out).toContain('**Maps:** 38 | **Type:** 6-mod | **Multiplier:** 1.63×');
  });

  it('includes neutralization in the shared numbers (bug #3 regression)', () => {
    const out = buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal,
      investmentNeutralization: 6448.1,
    });
    // 98537.6 + 6448.1 and 18456.6 + 6448.1
    expect(out).toContain('**Total Return:** 104985.7c | **Net Profit:** +24904.7c');
  });

  it('exports observed mixed-map math without changing the 6/8-mod wire field', () => {
    const observedMaps: ExportMapStats[] = [3, 4, 5, 6].map((explicitModCount) => ({
      quantity: 80, rarity: 50, packSize: 40, moreCurrency: 100, moreScarabs: 0,
      explicitModCount,
    }));
    const out = buildDiscordExport({
      maps: observedMaps,
      settings: settings({
        multiplyingModifiersAllocated: false, fragmentCountOverride: null, smallNodesAllocated: 0, mountingModifiers: true,
        scarabs: [],
      }),
      lootItems: [], baselineTotal: 0, investmentNeutralization: 0,
    });
    expect(out).toContain('**Type:** 6-mod | **Multiplier:** 1.09');
    expect(out).toContain('**Observed Mods:** 4.5 avg');
    expect(parseDiscordExport(out)?.mapType).toBe('6-mod');
  });

  it('does not apply the gem offset without a baseline (bug #2 regression)', () => {
    const out = buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal: 0,
      investmentNeutralization: 0,
    });
    // lootGain = rawReturn only: 198492.6 (no +45 offset, no baseline subtraction)
    expect(out).toContain('**Total Return:** 198492.6c');
  });
});

describe('buildDiscordExport <-> parseDiscordExport round-trip (wire-format lock)', () => {
  const parsed = parseDiscordExport(build());

  it('parses at all', () => { expect(parsed).not.toBeNull(); });

  it('recovers headline stats', () => {
    expect(parsed!.mapCount).toBe(38);
    expect(parsed!.mapType).toBe('6-mod');
    expect(parsed!.multiplier).toBeCloseTo(1.63, 6);
    expect(parsed!.avgQuant).toBe(83);
    expect(parsed!.avgRarity).toBe(63);
    expect(parsed!.avgPack).toBe(45);
    expect(parsed!.avgCurr).toBe(117);
  });

  it('recovers money figures', () => {
    expect(parsed!.perMapCost).toBeCloseTo(2107.4, 1); // all-in: totalInvest / maps
    expect(parsed!.totalInvest).toBeCloseTo(80081.0, 4);
    expect(parsed!.totalReturn).toBeCloseTo(98537.6, 4);
    expect(parsed!.netProfit).toBeCloseTo(18456.6, 4);
    expect(parsed!.divPerMap).toBeCloseTo(0.971, 4);
    expect(parsed!.divPrice).toBe(500);
  });

  it('recovers chisel, scarabs, deli, astrolabe', () => {
    expect(parsed!.chisel).toBe('Avarice');
    expect(parsed!.chiselPrice).toBe(150);
    expect(parsed!.scarabs).toEqual([
      'Horned Scarab of Preservation',
      'Horned Scarab of Bloodlines',
      'Breach Scarab of Instability',
      'Cartography Scarab of Risk',
      'Scarab of Wisps',
    ]);
    expect(parsed!.scarabCosts).toEqual([7, 100, 5, 70, 20]);
    expect(parsed!.deliOrbQty).toBe(4);
    expect(parsed!.deliOrbType).toBe('Fine');
    expect(parsed!.deliOrbPrice).toBeCloseTo(100, 4);
    expect(parsed!.astroType).toBe('Grasping Astrolabe');
    expect(parsed!.astroCount).toBe(7);
    expect(parsed!.astroPrice).toBeCloseTo(10, 4);
  });

  it('recovers exclusions, gems, tags context, group play, atlas url, regexes', () => {
    expect(parsed!.excludedDrops).toEqual([{ name: 'Enhance Support - 4/0 corrupted', value: 3600 }]);
    expect(parsed!.gemInfo).toEqual({ count: 9, buy: 45, sell: 3465, net: 3420 });
    expect(parsed!.isGroupPlay).toBe(false);
    expect(parsed!.atlasTreeUrl).toContain('pathofpathing.com');
    expect(parsed!.runRegex.length).toBeGreaterThan(0);
    expect(parsed!.slamRegex).toBe('');
  });

  it('emits compact derived setup and regex presentation without losing parsed values', () => {
    const exported = build();
    expect(exported).toContain('**Delirium Orbs:** 4x Fine @ 100c ea');
    expect(exported).toContain('**Astrolabe:** Grasping · 7x @ 10c ea');
    expect(exported).toContain('**Regex**');
    expect(exported).not.toMatch(/^Avg: /m);
    expect(exported).not.toContain('Slam:');
    expect(parsed).toMatchObject({
      deliOrbQty: 4,
      deliOrbType: 'Fine',
      deliOrbPrice: 100,
      astroType: 'Grasping Astrolabe',
      astroCount: 7,
      astroPrice: 10,
    });
  });

  it('flags group play when set', () => {
    const p = parseDiscordExport(buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal,
      investmentNeutralization: 0, isGroupPlay: true,
    }));
    expect(p!.isGroupPlay).toBe(true);
  });

  it('absent optional metadata parses as null across the board (legacy exports)', () => {
    expect(parsed!.groupSize).toBeNull();
    expect(parsed!.sessionMinutes).toBeNull();
    expect(parsed!.atlasPoints).toBeNull();
    expect(parsed!.atlasPointsMax).toBeNull();
  });

  it('round-trips the shared-metadata batch: group size, session time, atlas points', () => {
    const out = buildDiscordExport({
      maps, settings: settings({ atlasPoints: 112, atlasPointsMax: 138 }),
      lootItems, baselineTotal, investmentNeutralization: 0,
      isGroupPlay: true, groupSize: 3, sessionMinutes: 245,
    });
    expect(out).toContain('**Party Play:** Yes (3 players)');
    expect(out).toContain('**Session Time:** 245 min');
    expect(out).toContain('**Atlas Points:** 112/138');
    const p = parseDiscordExport(out);
    expect(p!.isGroupPlay).toBe(true);
    expect(p!.groupSize).toBe(3);
    expect(p!.sessionMinutes).toBe(245);
    expect(p!.atlasPoints).toBe(112);
    expect(p!.atlasPointsMax).toBe(138);
  });

  it('group without size emits the LEGACY bare line (old parsers keep working)', () => {
    const out = buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal,
      investmentNeutralization: 0, isGroupPlay: true, groupSize: null,
    });
    expect(out).toContain('**Party Play:** Yes');
    expect(out).not.toContain('players');
    const p = parseDiscordExport(out);
    expect(p!.isGroupPlay).toBe(true);
    expect(p!.groupSize).toBeNull();
  });

  it('shares bought pre-delirious maps as observations without claiming Orb costs', () => {
    const observedMaps: ExportMapStats[] = Array.from({ length: 3 }, () => ({
      quantity: 83,
      rarity: 63,
      packSize: 45,
      moreCurrency: 117,
      moreScarabs: 5,
      deliriousPct: 100,
      deliriumRewardTypes: ['Jewellery', 'Jewellery', 'Armour'],
    }));
    const out = buildDiscordExport({
      maps: observedMaps,
      settings: settings({
        baseMapCost: 250,
        advDeliOrbType: '',
        advDeliOrbQtyPerMap: 0,
        advDeliOrbPriceEach: 0,
      }),
      lootItems,
      baselineTotal,
      investmentNeutralization: 0,
    });
    expect(out).not.toContain('Delirium Orbs:');
    expect(out).toContain(
      '**Observed Delirium:** 3/3 maps | Levels: 100%x3 | Rewards: Jewellery x6, Armour x3',
    );
    expect(parseDiscordExport(out)?.observedDelirium).toEqual({
      sampleSize: 3,
      levelCounts: [{ percentage: 100, count: 3 }],
      rewardCounts: [
        { name: 'Jewellery', count: 6 },
        { name: 'Armour', count: 3 },
      ],
    });
  });

  it('no claim = no line: time <= 0 and half-missing points are suppressed', () => {
    const out = buildDiscordExport({
      maps, settings: settings({ atlasPoints: 112, atlasPointsMax: null }),
      lootItems, baselineTotal, investmentNeutralization: 0, sessionMinutes: 0,
    });
    expect(out).not.toContain('Session Time');
    expect(out).not.toContain('Atlas Points');
  });
});

describe('parseDiscordExport — real v1.0.62 fixture files', () => {
  const read = (f: string) =>
    readFileSync(fileURLToPath(new URL(`./__fixtures__/${f}`, import.meta.url)), 'utf-8');

  it('reads the real preservation export (values are the OLD buggy output — parser lock only)', () => {
    const p = parseDiscordExport(read('export_preservation_38maps_BUGGY.txt'));
    expect(p).not.toBeNull();
    expect(p!.mapCount).toBe(38);
    expect(p!.perMapCost).toBeCloseTo(1852.0, 4);
    expect(p!.totalInvest).toBeCloseTo(72496.0, 4);
    expect(p!.netProfit).toBeCloseTo(26041.6, 4);
    expect(p!.scarabs).toContain('Horned Scarab of Preservation');
    expect(p!.gemInfo).toEqual({ count: 9, buy: 45, sell: 3465, net: 3420 });
  });

  it('reads the real no-preservation export', () => {
    const p = parseDiscordExport(read('export_no_preservation_38maps.txt'));
    expect(p).not.toBeNull();
    expect(p!.mapCount).toBe(38);
    expect(p!.perMapCost).toBeCloseTo(1850.0, 4);
    expect(p!.totalInvest).toBeCloseTo(72420.0, 4);
    expect(p!.netProfit).toBeCloseTo(26117.6, 4);
    expect(p!.isGroupPlay).toBe(false);
  });
});

describe('export decoration is swappable without breaking re-import (Parts 1+2)', () => {
  it('parses identically after every unicode marker is swapped for a <:name:id> ref', () => {
    const out = build();
    // Simulate the DEFERRED bot-posted path: each unicode marker replaced by its
    // application-emoji reference. Import must be indifferent to the swap.
    let botStyle = out;
    for (const e of Object.values(EXPORT_EMOJI)) {
      botStyle = botStyle.split(e.uni).join(`<:${e.name}:100000000000000000>`);
    }
    expect(botStyle).not.toBe(out); // the swap actually changed something
    const a = parseDiscordExport(out);
    const b = parseDiscordExport(botStyle);
    expect(a).not.toBeNull();
    expect(b).toEqual(a);
  });

  it('recovers the exact run expression from compact and legacy card labels', () => {
    const expression = '"packs.*[5-9]\\d" "rar.*\\d"';
    for (const label of ['Regex', 'Run']) {
      for (const marker of ['', '🔍 ', '<:wl_regex:100000000000000000> ']) {
        const card = '[WraeclastLedger Session]\n**Maps:** 4\n' + marker + '**' + label + ':** `' + expression + '`';
        expect(parseDiscordExport(card)?.runRegex).toBe(expression);
      }
    }
  });

  it('registry defines a unicode glyph, plain label, and app-emoji name for every marker', () => {
    for (const e of Object.values(EXPORT_EMOJI)) {
      expect(e.uni.length).toBeGreaterThan(0);
      expect(e.plain.length).toBeGreaterThan(0);
      expect(e.name.length).toBeGreaterThan(0);
    }
  });
});

describe('strategy-versioning update marker (design v3.1 client half)', () => {
  const UUID = 'be00f19f-b74c-4c4f-9a1c-ee54d2ffaabc';

  const buildWith = (updateStrategyId: string | null) => buildDiscordExport({
    maps, settings: settings(), lootItems, baselineTotal,
    investmentNeutralization: 0,
    stratName: 'Testy strategy', stratNotes: 'some notes',
    updateStrategyId,
  });

  it('emits the marker line directly under the header when a target is set', () => {
    const out = buildWith(UUID);
    const lines = out.split('\n');
    expect(lines[0]).toBe('[WraeclastLedger Session]');
    expect(lines[1]).toBe(`Update strategy: ${UUID}`);
  });

  it('emits NO marker without a target (legacy wire format unchanged)', () => {
    const out = buildWith(null);
    expect(out).not.toContain('Update strategy:');
  });

  it('round-trips: parse recovers the uuid AND the strategy name stays correct with the marker ABOVE the Strategy: line', () => {
    const p = parseDiscordExport(buildWith(UUID));
    expect(p).not.toBeNull();
    expect(p!.updateStrategyId).toBe(UUID);
    // The live TEST-bot bug: the unanchored Strategy: matcher must never read
    // the uuid as the name. Marker sits above the name line in our export.
    expect(p!.strategyName).toBe('Testy strategy');
    expect(p!.strategyNotes).toBe('some notes');
  });

  it('marker BELOW the Strategy: line also parses (position-independent strip)', () => {
    const out = buildWith(null) + `\nUpdate strategy: ${UUID}`;
    const p = parseDiscordExport(out);
    expect(p!.updateStrategyId).toBe(UUID);
    expect(p!.strategyName).toBe('Testy strategy');
  });

  it('malformed marker: stripped from the working text, exposed as null', () => {
    const bad = buildWith(null).replace(
      '[WraeclastLedger Session]',
      '[WraeclastLedger Session]\nUpdate strategy: not-a-uuid',
    );
    const p = parseDiscordExport(bad);
    expect(p).not.toBeNull();
    expect(p!.updateStrategyId).toBeNull();
    expect(p!.strategyName).toBe('Testy strategy'); // never polluted by the bad marker
  });

  it('legacy export without a marker exposes null', () => {
    const p = parseDiscordExport(buildWith(null));
    expect(p!.updateStrategyId).toBeNull();
  });

  it('uppercase uuid is normalised to lowercase', () => {
    const p = parseDiscordExport(buildWith(UUID.toUpperCase()));
    expect(p!.updateStrategyId).toBe(UUID);
  });
});

describe('strategy evidence wire markers', () => {
  const UUID = 'be00f19f-b74c-4c4f-9a1c-ee54d2ffaabc';
  const RUN_KEY = `sha256-v1:${'a'.repeat(64)}`;
  const FINGERPRINT = `sha256-v1:${'b'.repeat(64)}`;

  const buildEvidence = () => buildDiscordExport({
    maps, settings: settings(), lootItems, baselineTotal,
    investmentNeutralization: 0,
    evidence: {
      targetStrategyId: UUID,
      expectedRevision: 7,
      runKey: RUN_KEY,
      runStartedAt: '2026-07-29T18:00:00.000Z',
      runEndedAt: '2026-07-29T18:30:00.000Z',
      setupFingerprint: FINGERPRINT,
    },
  });

  it('emits all four evidence markers as one atomic wire operation', () => {
    expect(buildEvidence().split('\n').slice(0, 5)).toEqual([
      '[WraeclastLedger Session]',
      `Add evidence to: ${UUID}@7`,
      `Evidence run: ${RUN_KEY}`,
      'Run window: 2026-07-29T18:00:00.000Z/2026-07-29T18:30:00.000Z',
      `Setup fingerprint: ${FINGERPRINT}`,
    ]);
  });

  it('round-trips every evidence marker by text label', () => {
    const exported = buildEvidence();
    expect(exported).toContain('**Multiplying Modifiers:** 5 fragments');
    expect(parseDiscordExport(exported)).toMatchObject({
      operation: 'evidence',
      operationError: null,
      evidenceTargetStrategyId: UUID,
      evidenceExpectedRevision: 7,
      evidenceRunKey: RUN_KEY,
      evidenceRunStartedAt: '2026-07-29T18:00:00.000Z',
      evidenceRunEndedAt: '2026-07-29T18:30:00.000Z',
      setupFingerprint: FINGERPRINT,
      multiplyingModifiersAllocated: true,
      multiplyingModifiersFragmentCount: 5,
    });
  });

  it('round-trips an allocated Multiplying Modifiers fragment count', () => {
    const exported = buildDiscordExport({
      maps,
      settings: settings({
        multiplyingModifiersAllocated: true,
        fragmentCountOverride: 4,
      }),
      lootItems,
      baselineTotal,
      investmentNeutralization: 0,
    });
    expect(exported).toContain('**Multiplying Modifiers:** 4 fragments');
    expect(parseDiscordExport(exported)).toMatchObject({
      multiplyingModifiersAllocated: true,
      multiplyingModifiersFragmentCount: 4,
    });
  });

  it('rejects mutually exclusive update and evidence operations', () => {
    expect(() => buildDiscordExport({
      maps, settings: settings(), lootItems, baselineTotal,
      investmentNeutralization: 0,
      updateStrategyId: UUID,
      evidence: {
        targetStrategyId: UUID,
        expectedRevision: 7,
        runKey: RUN_KEY,
        runStartedAt: '2026-07-29T18:00:00.000Z',
        runEndedAt: '2026-07-29T18:30:00.000Z',
        setupFingerprint: FINGERPRINT,
      },
    })).toThrow(/both an update and evidence/);
  });

  it('never lets partial or competing marker sets fall through as a share', () => {
    const partial = buildEvidence().replace(`Setup fingerprint: ${FINGERPRINT}\n`, '');
    expect(parseDiscordExport(partial)).toMatchObject({
      operation: null,
      operationError: 'incomplete_evidence_markers',
    });

    const competing = `${buildEvidence()}\nUpdate strategy: ${UUID}`;
    expect(parseDiscordExport(competing)).toMatchObject({
      operation: null,
      operationError: 'multiple_operation_markers',
    });
  });
});

describe('Allflame strategy taxonomy tags', () => {
  it('round-trips Bestiary and the single Trarthus mechanic tag through the Discord wire', () => {
    const exported = buildDiscordExport({
      maps: [{ quantity: 80, rarity: 60, packSize: 40, moreCurrency: 100, moreScarabs: 0 }],
      settings: settings({ leagueName: 'Allflame' }),
      lootItems: [], baselineTotal: 0, investmentNeutralization: 0,
      shareTags: ['bestiary', 'trarthus'],
    });
    expect(exported).toContain('**Tags:** bestiary, trarthus');
    expect(parseDiscordExport(exported)?.typeTags).toEqual(['bestiary', 'trarthus']);
  });
});

describe('loot evidence wire', () => {
  it('round-trips item-level CSV gains and visibly sourced manual additions', () => {
    const baselineItems: LootItem[] = [
      { id: 'base-div', name: 'Divine Orb', tab: 'curr', quantity: '1', price: '100', total: 100, excluded: false },
    ];
    const returnItems: LootItem[] = [
      { id: 'return-div', name: 'Divine Orb', tab: 'curr', quantity: '3', price: '100', total: 300, excluded: false },
    ];
    const exported = buildDiscordExport({
      maps: [{ quantity: 80, rarity: 60, packSize: 40, moreCurrency: 100, moreScarabs: 0 }],
      settings: settings({
        advGemCount: 0, advGemBuyPrice: 0, advGemSellPrice: 0, advGemName: '',
        baseMapCost: 0, scarabs: [], advChaos: 0, advExalt: 0, advScour: 0, advAlch: 0,
        advDeliOrbType: '', advDeliOrbQtyPerMap: 0, advAstrolabeType: '',
      }),
      lootItems: returnItems,
      baselineItems,
      baselineTotal: 100,
      manualLootItems: [{
        id: 'manual-blueprint', name: 'Unpriced Blueprint', quantity: 1,
        total: 75, category: 'League', note: 'Missing from WealthyExile',
      }],
      investmentNeutralization: 0,
    });
    expect(exported).toContain('**Total Return:** 275.0c');
    expect(exported).toContain('Loot Evidence: wl1.');
    const parsed = parseDiscordExport(exported);
    expect(parsed?.lootSummaryInvalid).toBe(false);
    expect(parsed?.lootSummary).toMatchObject({
      csvNet: 200,
      manualTotal: 75,
      reportedReturn: 275,
    });
    expect(parsed?.lootSummary?.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Divine Orb', source: 'wealthyexile', value: 200 }),
      expect.objectContaining({ name: 'Unpriced Blueprint', source: 'manual', value: 75 }),
    ]));
  });

  it('keeps the strategy parseable while flagging malformed loot evidence', () => {
    const malformed = build().replace(/^Loot Evidence:.*$/m, 'Loot Evidence: wl1.not-valid-compressed-data');
    const parsed = parseDiscordExport(malformed);
    expect(parsed).not.toBeNull();
    expect(parsed?.lootSummary).toBeNull();
    expect(parsed?.lootSummaryInvalid).toBe(true);
  });
});

it('leaves author notes intact on a Thread share and its update', () => {
  const input = { maps, settings: settings({ leagueName: 'Covens', threadSlots: [{ name: 'Breach Thread', count: 8, price: 2 }],
    ember: { name: 'Allflame Ember of Toads', price: 3 } }), lootItems: [], baselineTotal: 0, investmentNeutralization: 0 };
  const first = parseDiscordExport(buildDiscordExport(input))!;
  expect(first.multiplyingModifiersAllocated).toBeNull();
  expect(first.strategyNotes).toBe('');
  const updated = parseDiscordExport(buildDiscordExport({ ...input, stratNotes: 'Keep this | Map device per map: 8 x Breach Thread @ 2c',
    settings: { ...input.settings, ember: undefined } }))!;
  expect(updated.strategyNotes).toBe('Keep this | Map device per map: 8 x Breach Thread @ 2c');
});

it('shares Atlas Drops and Thread observations with their own sample sizes in a mixed session', () => {
  const input = { maps: [{ ...maps[0], quantity: 0, atlasDrops: 88, moreThreads: 35 }, { ...maps[0], quantity: 24 }],
    settings: settings(), lootItems: [], baselineTotal: 0, investmentNeutralization: 0 };
  const first = parseDiscordExport(buildDiscordExport(input))!;
  expect(first.avgQuant).toBe(24);
  expect(first.strategyNotes).toBe('');
  expect(parseDiscordExport(buildDiscordExport({ ...input, stratNotes: first.strategyNotes }))?.strategyNotes).toBe(first.strategyNotes);
});
