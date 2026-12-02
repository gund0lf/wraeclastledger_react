import { covensProjectionTiles, covensRewardKeys } from './covensProjections';
import { version } from '../../../../package.json';
import { getManifest } from './gameData';
import { COVENS_AFFIXES } from '../../../shared/gameData/nightmareBuilderRewards';
import { allocatedChoiceNodes } from './atlasChoices';
import { parseMapClipboard, recoverExactModifierCount } from './mapParser';
import { describeMapEffects } from './profit';
import { parseLootCsv } from './lootUtils';
import { buildDiscordExport } from './discordExport';
import { parseDiscordExport } from './parseDiscordExport';
import { deriveShareTags } from './shareTags';
import { deriveAtlasCalcSettingsSnapshot } from '../../../shared/atlasStats';
/**
 * profit.test.ts — WP1 test suite for the extracted profit engine.
 *
 * The "Sad fixture" below is the REAL constructed 38-map session from
 * 2026-07-02 (see __fixtures__/README.md). Expected values were hand-verified
 * by Sad and corrected for the stale-rolling bug:
 *   Advanced Costs: chaos 750 + exalt 700 + scour 100 + alch 100 = 1650c,
 *   astrolabe 7x10 = 70c, deli 4/map x 100c -> live rolling @38 maps = 16920c.
 */
import { describe, it, expect } from 'vitest';
import { SessionSettings, LootItem, MapData } from '../types';
import {
  computeCosts, computeProfit, computeMultiplier, deviceInvestment,
  computeRollingSessionTotal, hasInvestmentCosts, isPreservationScarab, resolveFragmentCount,
} from './profit';

/* ------------------------------------------------------------------ */
/* Fixture builders                                                    */
/* ------------------------------------------------------------------ */

const baseSettings = (over: Partial<SessionSettings> = {}): SessionSettings => ({
  divinePrice: 0,
  chiselUsed: false, chiselType: '', chiselPrice: 0,
  mapType: '6-mod', isSplitSession: false,
  multiplyingModifiersAllocated: false, fragmentCountOverride: null, smallNodesAllocated: 0, mountingModifiers: false,
  baseMapCost: 0,
  scarabs: Array(5).fill(null).map(() => ({ name: '', cost: 0 })),
  atlasBonus: false,
  leagueName: '', atlasDetectedTags: [],
  advChaos: 0,
  advExalt: 0, advExaltPrice: 0,
  advScour: 0, advScourPrice: 0,
  advAlch: 0, advAlchPrice: 0,
  advDeliOrbType: '', advDeliOrbQtyPerMap: 0, advDeliOrbPriceEach: 0,
  advSplitPrice: 0,
  advAstrolabeType: '', advAstrolabePrice: 0, advAstrolabeCount: 0,
  advGemCount: 0, advGemBuyPrice: 0, advGemSellPrice: 0, advGemName: '',
  regexExclusions: [],
  atlasTreeUrl: 'https://pathofpathing.com',
  atlasPoints: null, atlasPointsMax: null,
  updateTargetStrategyId: null, updateTargetStrategyName: null,
  evidenceTargetStrategyId: null, evidenceTargetStrategyName: null,
  evidenceTargetExpectedRevision: null, evidenceTargetSetupFingerprint: null,
  ...over,
});

const loot = (total: number, excluded = false, name = 'Divine Orb'): LootItem => ({
  id: name + total, name, tab: 'curr', quantity: '1', price: '', total, excluded,
});

const observedMap = (explicitModCount?: number, isUnidentified = false): MapData => ({
  id: crypto.randomUUID(), tier: 16, name: 'Observed Map', quantity: 0, rarity: 0,
  packSize: 0, quality: 0, qualityType: '', moreCurrency: 0, moreMaps: 0,
  moreScarabs: 0, moreDivCards: 0, modCount: explicitModCount ?? 0,
  explicitModCount, isOriginator: false, isEmpoweredMirage: false,
  isNightmare: false, isCorrupted: false, isUnidentified,
});

it('values gained and spent quantities even when a price change cancels the visible stash delta', () => {
  const header = 'Name,Tab,Quantity,Price,Total\n';
  const baselineItems = parseLootCsv(header + 'A,One,1,10,10\nA,Two,1,10,10\nB,One,3,4,12\nC,One,4,6,24');
  const lootItems = parseLootCsv(header + 'A,One,4,5,20\nC,One,4,3,12\nNew,One,1,20,20');
  const result = computeProfit({
    settings: baseSettings({ baseMapCost: 2 }), mapCount: 2, baselineItems, baselineTotal: 56, lootItems,
    manualLootItems: [{ id: 'm', name: 'Manual', category: 'Other', quantity: 1, total: 6, note: '' }],
    investmentNeutralization: 3,
  });
  // Inventory is +10 for A, -12 for B and +20 for New. C lost value at the same quantity.
  expect(result).toMatchObject({ marketRevaluation: -22, lootGain: 27, totalInvest: 4, net: 23, cPerMap: 11.5 });
});

it('removes only the farmed Lock from profit and the published evidence, and restores both on undo', () => {
  const header = 'Name,Tab,Quantity,Price,Total\n';
  const baselineItems = parseLootCsv(header + "Hinekora's Lock,A,9,27258,245322\nSpent,A,2,5,10");
  const original = parseLootCsv(header + "Hinekora's Lock,B,10,34504,345040\nOther,B,1,100,100");
  for (const excluded of [false, true, false]) {
    const lootItems = original.map(item => ({ ...item, excluded: excluded && item.name === "Hinekora's Lock" }));
    const input = {
      maps: [observedMap(), observedMap()], mapCount: 2, baselineItems, baselineTotal: 245332,
      settings: baseSettings({ divinePrice: 139, baseMapCost: 2 }), lootItems, investmentNeutralization: 0,
    };
    const expected = excluded ? 90 : 34594;
    expect(computeProfit(input)).toMatchObject({
      lootGain: expected, net: expected - 4, cPerMap: (expected - 4) / 2,
      marketRevaluation: excluded ? 0 : 65214,
    });
    const share = parseDiscordExport(buildDiscordExport(input));
    expect(share?.netProfit).toBe(expected - 4);
    expect(share?.divPerMap).toBeCloseTo((expected - 4) / 2 / 139, 3);
    expect(share?.lootSummary).toMatchObject({
      inventoryFlow: expected, csvNet: expected, csvNegative: -10, reportedReturn: expected,
    });
    expect(share?.lootSummary?.rows.some(row => row.name === "Hinekora's Lock")).toBe(!excluded);
    expect(share?.excludedDrops).toEqual(excluded ? [{ name: "Hinekora's Lock", value: 34504 }] : []);
  }
});

it.each([
  [12, 9, 3, 0, 0],   // unchanged holdings, checked across tabs
  [9, 12, 3, 3, 15],  // six acquired, three excluded
  [9, 6, 2, -1, 0],   // one actually spent
])('accounts for %i starting copies, %i checked and %i unchecked', (opening, kept, unchecked, flow, excludedValue) => {
  const header = 'Name,Tab,Quantity,Price,Total\n';
  const price = 5;
  const baselineItems = parseLootCsv(header + `Stacks,Old,${opening},2,${opening * 2}`);
  const lootItems = parseLootCsv(header + `Stacks,A,${kept},${price},${kept * price}\nStacks,B,${unchecked},${price},${unchecked * price}`)
    .map(item => ({ ...item, excluded: item.tab === 'B' }));
  const profit = computeProfit({ settings: baseSettings(), mapCount: 1, baselineItems,
    baselineTotal: baselineItems.reduce((sum, item) => sum + item.total, 0), lootItems });
  expect(profit.lootGain).toBe(flow * price);
  expect(profit.excludedDrops).toEqual(excludedValue ? [{ name: 'Stacks', value: excludedValue }] : []);
});

/** The Sad fixture — preservation variant. */
const SAD_PRESERVATION = (): SessionSettings => baseSettings({
  divinePrice: 500,
  baseMapCost: 1500,
  chiselUsed: true, chiselType: 'Avarice', chiselPrice: 150,
  mapType: '6-mod',
  multiplyingModifiersAllocated: true, fragmentCountOverride: 5, smallNodesAllocated: 16, mountingModifiers: true,
  scarabs: [
    { name: 'Horned Scarab of Preservation', cost: 7 },
    { name: 'Horned Scarab of Bloodlines',   cost: 100 },
    { name: 'Breach Scarab of Instability',  cost: 5 },
    { name: 'Cartography Scarab of Risk',    cost: 70 },
    { name: 'Scarab of Wisps',               cost: 20 },
  ],
  advChaos: 750,
  advExalt: 500, advExaltPrice: 700,
  advScour: 500, advScourPrice: 100,
  advAlch: 500, advAlchPrice: 100,
  advDeliOrbType: 'Fine', advDeliOrbQtyPerMap: 4, advDeliOrbPriceEach: 100,
  advAstrolabeType: 'Grasping Astrolabe', advAstrolabePrice: 10, advAstrolabeCount: 7,
  advGemCount: 9, advGemBuyPrice: 5, advGemSellPrice: 385, advGemName: 'Enhance',
  leagueName: 'Ancestors',
});

/** Same session with the Preservation scarab swapped for a second 5c Breach scarab. */
const SAD_NO_PRESERVATION = (): SessionSettings => {
  const s = SAD_PRESERVATION();
  s.scarabs = [
    { name: 'Breach Scarab of Instability',  cost: 5 },
    { name: 'Horned Scarab of Bloodlines',   cost: 100 },
    { name: 'Breach Scarab of Instability',  cost: 5 },
    { name: 'Cartography Scarab of Risk',    cost: 70 },
    { name: 'Scarab of Wisps',               cost: 20 },
  ];
  return s;
};

const N = 38;
// Loot chosen so lootGain lands on the hand-verified 98537.6c:
// rawReturn + gemBuyOffset(45) - baseline(100000) = 98537.6
const BASELINE = 100000;
const RAW_RETURN = 198492.6;
const SAD_LOOT: LootItem[] = [
  loot(RAW_RETURN),
  loot(3600, true, 'Enhance Support - 4/0 corrupted'), // excluded gem sale
];

/* ------------------------------------------------------------------ */
/* Rolling session total (stale-rolling regression)                    */
/* ------------------------------------------------------------------ */

describe('computeRollingSessionTotal', () => {
  it('charges Originator orb spend once across maps alongside ordinary Exalted spend', () => {
    const legacy = baseSettings({ advExalt: 3, advExaltPrice: 9 });
    const crafted = { ...legacy, advOriginatorExalt: 4, advOriginatorExaltPrice: 60 };
    expect(computeRollingSessionTotal(legacy, 8)).toBe(9);
    expect(computeCosts(crafted, 1).totalInvest).toBe(69);
    expect(computeCosts(crafted, 8).totalInvest).toBe(69);
  });

  it('scales delirium orb cost with map count (regression: stored rollingCostPerMap froze)', () => {
    const s = SAD_PRESERVATION();
    // At mapCount 1 this reproduces the exact stale value the app displayed: 2120c
    expect(computeRollingSessionTotal(s, 1)).toBeCloseTo(2120, 6);
    // At the real map count it must be live: 1650 + 70 + 4*100*38 = 16920c
    expect(computeRollingSessionTotal(s, N)).toBeCloseTo(16920, 6);
  });

  it('clamps map count to 1 so configured costs are visible before the first parse', () => {
    const s = SAD_PRESERVATION();
    expect(computeRollingSessionTotal(s, 0)).toBeCloseTo(2120, 6);
  });

  it('does not charge hidden Delirium or Astrolabe values after their type is cleared', () => {
    const s = SAD_PRESERVATION();
    s.advDeliOrbType = '';
    s.advAstrolabeType = '';
    expect(computeRollingSessionTotal(s, N)).toBeCloseTo(1650, 6);
  });
});

/* ------------------------------------------------------------------ */
/* Preservation split                                                  */
/* ------------------------------------------------------------------ */

describe('computeCosts — preservation split', () => {
  it('detects preservation scarabs case-insensitively', () => {
    expect(isPreservationScarab('Horned Scarab of Preservation')).toBe(true);
    expect(isPreservationScarab('Breach Scarab of Instability')).toBe(false);
  });

  it('with preservation: only Preservation scarabs are per-map; the rest are one-time', () => {
    const c = computeCosts(SAD_PRESERVATION(), N);
    expect(c.hasPreservation).toBe(true);
    expect(c.perMapScarabs).toBe(7);
    expect(c.oneTimeScarabs).toBe(195); // 100 + 5 + 70 + 20
    expect(c.perMapBase).toBe(1657);    // 1500 + 150 + 7
  });

  it('without preservation: all scarabs are per-map, nothing is one-time', () => {
    const c = computeCosts(SAD_NO_PRESERVATION(), N);
    expect(c.hasPreservation).toBe(false);
    expect(c.perMapScarabs).toBe(200);
    expect(c.oneTimeScarabs).toBe(0);
    expect(c.perMapBase).toBe(1850);    // 1500 + 150 + 200
  });

  it('does not charge an orphaned scarab price after its name is cleared', () => {
    const s = baseSettings({ scarabs: [{ name: '', cost: 99 }] });
    const c = computeCosts(s, 10);
    expect(c.perMapScarabs).toBe(0);
    expect(c.totalInvest).toBe(0);
  });
});

describe('hasInvestmentCosts', () => {
  it('recognises scarab-only and chisel-only investment', () => {
    const scarabOnly = baseSettings({
      scarabs: [
        { name: 'Trarthan Scarab', cost: 17 },
        ...Array(4).fill(null).map(() => ({ name: '', cost: 0 })),
      ],
    });
    const chiselOnly = baseSettings({ chiselType: 'Avarice', chiselPrice: 5 });

    expect(hasInvestmentCosts(scarabOnly, 1)).toBe(true);
    expect(hasInvestmentCosts(chiselOnly, 1)).toBe(true);
    expect(hasInvestmentCosts(baseSettings(), 1)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* PARITY — the hand-verified Sad fixture                              */
/* ------------------------------------------------------------------ */

describe('computeProfit — Sad fixture parity (hand-verified 2026-07-02)', () => {
  it('preservation session: invest 80081c, net +18456.6c, 0.971 d/map', () => {
    const p = computeProfit({
      settings: SAD_PRESERVATION(), mapCount: N,
      lootItems: SAD_LOOT, baselineTotal: BASELINE,
    });
    expect(p.hasBl).toBe(true);
    expect(p.gemBuyOffset).toBe(45);              // 9 x 5c, baseline present
    expect(p.lootGain).toBeCloseTo(98537.6, 4);
    expect(p.rollingSessionTotal).toBeCloseTo(16920, 6);
    expect(p.totalInvest).toBeCloseTo(80081, 4);  // 1657*38 + 16920 + 195
    expect(p.net).toBeCloseTo(18456.6, 4);
    expect(p.cPerMap).toBeCloseTo(485.7, 1);
    expect(p.divPerMap).toBeCloseTo(0.971, 3);
  });

  it('no-preservation session: invest 87220c, net +11317.6c, 0.596 d/map', () => {
    const p = computeProfit({
      settings: SAD_NO_PRESERVATION(), mapCount: N,
      lootItems: SAD_LOOT, baselineTotal: BASELINE,
    });
    expect(p.totalInvest).toBeCloseTo(87220, 4);  // 1850*38 + 16920
    expect(p.net).toBeCloseTo(11317.6, 4);
    expect(p.cPerMap).toBeCloseTo(297.8, 1);
    expect(p.divPerMap).toBeCloseTo(0.596, 3);
  });
});

/* ------------------------------------------------------------------ */
/* Gem buy offset gating (ShareModal bug #2 regression)                */
/* ------------------------------------------------------------------ */

describe('computeProfit — gemBuyOffset gating', () => {
  it('applies the offset only when a baseline exists', () => {
    const s = SAD_PRESERVATION();
    const withBl = computeProfit({ settings: s, mapCount: N, lootItems: SAD_LOOT, baselineTotal: BASELINE });
    expect(withBl.gemBuyOffset).toBe(45);

    const noBl = computeProfit({ settings: s, mapCount: N, lootItems: SAD_LOOT, baselineTotal: 0 });
    expect(noBl.hasBl).toBe(false);
    expect(noBl.gemBuyOffset).toBe(0);
    // Without a baseline the full raw return counts as loot gain (no subtraction, no offset)
    expect(noBl.lootGain).toBeCloseTo(RAW_RETURN, 4);
  });

  it('adds explicitly manual loot only when a return CSV exists', () => {
    const s = baseSettings();
    const manualLootItems = [{
      id: 'manual-1', name: 'Unpriced Blueprint', quantity: 1,
      total: 500, category: 'Other' as const, note: 'Unpriced by WealthyExile',
    }];
    const withReturn = computeProfit({
      settings: s, mapCount: 1, lootItems: [loot(1000)],
      manualLootItems, baselineTotal: 100,
    });
    expect(withReturn.manualReturn).toBe(500);
    expect(withReturn.lootGain).toBe(1400);

    const withoutReturn = computeProfit({
      settings: s, mapCount: 1, lootItems: [], manualLootItems, baselineTotal: 100,
    });
    expect(withoutReturn.manualReturn).toBe(0);
    expect(withoutReturn.lootGain).toBe(0);
  });

  it('requires a configured gem name, count, and buy price', () => {
    const s = SAD_PRESERVATION();
    s.advGemName = '';
    const p = computeProfit({ settings: s, mapCount: N, lootItems: SAD_LOOT, baselineTotal: BASELINE });
    expect(p.gemBuyOffset).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Neutralization (ShareModal bug #3 regression)                       */
/* ------------------------------------------------------------------ */

describe('computeProfit — investment neutralization', () => {
  it('adds the neutralized amount to loot gain and net', () => {
    const s = SAD_PRESERVATION();
    const base = computeProfit({ settings: s, mapCount: N, lootItems: SAD_LOOT, baselineTotal: BASELINE });
    const neut = computeProfit({
      settings: s, mapCount: N, lootItems: SAD_LOOT, baselineTotal: BASELINE,
      investmentNeutralization: 6448.1,
    });
    expect(neut.lootGain - base.lootGain).toBeCloseTo(6448.1, 4);
    expect(neut.net - base.net).toBeCloseTo(6448.1, 4);
  });
});

/* ------------------------------------------------------------------ */
/* Split sessions, edge cases                                          */
/* ------------------------------------------------------------------ */

describe('computeCosts — split sessions', () => {
  it('halves map+chisel+split, keeps scarabs per-run, does not halve rolling costs', () => {
    const s = SAD_NO_PRESERVATION();
    s.advSplitPrice = 2;
    const c = computeCosts(s, N);
    expect(c.perMapBase).toBeCloseTo((1500 + 150 + 2) / 2 + 200, 6);
    expect(c.rollingSessionTotal).toBeCloseTo(16920, 6); // unaffected by split
  });
});

describe('computeProfit — edge cases', () => {
  it('zero maps: no NaN/Infinity, per-map figures are 0', () => {
    const p = computeProfit({ settings: SAD_PRESERVATION(), mapCount: 0, lootItems: [], baselineTotal: 0 });
    expect(p.cPerMap).toBe(0);
    expect(p.divPerMap).toBe(0);
    expect(Number.isFinite(p.totalInvest)).toBe(true);
    expect(p.hasReturn).toBe(false);
    expect(p.lootGain).toBe(0);
  });

  it('divine price falls back to 1 for conversions', () => {
    const s = SAD_PRESERVATION();
    s.divinePrice = 0;
    const p = computeProfit({ settings: s, mapCount: N, lootItems: SAD_LOOT, baselineTotal: BASELINE });
    expect(p.div).toBe(1);
    expect(p.divPerMap).toBeCloseTo(p.cPerMap, 6);
  });

  it('excluded loot items do not count toward the return', () => {
    const p = computeProfit({
      settings: SAD_PRESERVATION(), mapCount: N,
      lootItems: [loot(1000), loot(9999, true, 'Excluded Thing')],
      baselineTotal: 0,
    });
    expect(p.rawReturn).toBe(1000);
  });
});

/* ------------------------------------------------------------------ */
/* Multiplier                                                          */
/* ------------------------------------------------------------------ */

describe('resolveFragmentCount', () => {
  it('returns off and ignores slots and overrides when the node is not allocated', () => {
    const result = resolveFragmentCount(baseSettings({
      fragmentCountOverride: 4,
      scarabs: [{ name: 'Sacrifice at Dusk', cost: 1 }],
    }));
    expect(result).toEqual({ count: 0, source: 'off', effect: 0 });
  });

  it('preserves a legacy/imported override before observed Investment slots', () => {
    const result = resolveFragmentCount(baseSettings({
      multiplyingModifiersAllocated: true,
      fragmentCountOverride: 4,
      scarabs: [{ name: 'Sacrifice at Dusk', cost: 1 }, { name: 'Sacrifice at Dawn', cost: 1 }],
    }));
    expect(result).toEqual({ count: 4, source: 'override', effect: 12 });
  });

  it('preserves an explicit zero as a fallback rather than treating it as off', () => {
    const result = resolveFragmentCount(baseSettings({
      multiplyingModifiersAllocated: true,
      fragmentCountOverride: 0,
    }));
    expect(result).toEqual({ count: 0, source: 'override', effect: 0 });
  });

  it('observes occupied Investment slots when no override exists', () => {
    const result = resolveFragmentCount(baseSettings({
      multiplyingModifiersAllocated: true,
      scarabs: [{ name: 'Fragment A', cost: 0 }, { name: '', cost: 99 }, { name: 'Fragment B', cost: 1 }],
    }));
    expect(result).toEqual({ count: 2, source: 'observed', effect: 6 });
  });

  it('uses the fully unlocked device capacity when no occupied slots are observed', () => {
    const result = resolveFragmentCount(baseSettings({ multiplyingModifiersAllocated: true }));
    expect(result).toEqual({ count: 5, source: 'default', effect: 15 });
  });

  it('clamps and rounds overrides to the map-device capacity', () => {
    expect(resolveFragmentCount(baseSettings({
      multiplyingModifiersAllocated: true,
      fragmentCountOverride: 99,
    })).count).toBe(5);
    expect(resolveFragmentCount(baseSettings({
      multiplyingModifiersAllocated: true,
      fragmentCountOverride: 2.6,
    })).count).toBe(3);
  });
});

describe('computeMultiplier', () => {
  it('reproduces the Sad fixture multiplier: 1.63x (5 frags, 16 nodes, mounting, 1 Risk scarab)', () => {
    const m = computeMultiplier(SAD_PRESERVATION());
    expect(m.fragmentEffect).toBe(15);
    expect(m.nodeEffect).toBe(32);
    expect(m.scarabOfRiskMods).toBe(2);
    expect(m.effectiveMods).toBe(8);   // 6-mod base + 2 from Scarab of Risk
    expect(m.mountBonus).toBe(16);
    expect(m.multiplier).toBeCloseTo(1.63, 6);
  });

  it('8-mod base and no mounting', () => {
    const m = computeMultiplier(baseSettings({
      mapType: '8-mod', multiplyingModifiersAllocated: true, fragmentCountOverride: 2, smallNodesAllocated: 10, mountingModifiers: false,
    }));
    expect(m.effectiveMods).toBe(8);
    expect(m.mountBonus).toBe(0);
    expect(m.multiplier).toBeCloseTo(1 + (6 + 20) / 100, 6);
  });

  it('mounting scales with effective mods including multiple Risk scarabs', () => {
    const m = computeMultiplier(baseSettings({
      mapType: '8-mod', mountingModifiers: true,
      scarabs: [
        { name: 'Cartography Scarab of Risk', cost: 1 },
        { name: 'Cartography Scarab of Risk', cost: 1 },
        { name: '', cost: 0 }, { name: '', cost: 0 }, { name: '', cost: 0 },
      ],
    }));
    expect(m.effectiveMods).toBe(12);  // 8 + 2 + 2
    expect(m.mountBonus).toBe(24);
  });

  it('uses the exact observed average for a complete four-map sample', () => {
    const maps = [3, 4, 5, 6].map((count) => observedMap(count));
    const m = computeMultiplier(baseSettings({ mountingModifiers: true }), maps);
    expect(m.usesObservedMods).toBe(true);
    expect(m.observedModAverage).toBe(4.5);
    expect(m.effectiveMods).toBe(4.5);
    expect(m.mountBonus).toBe(9);
    expect(m.multiplier).toBeCloseTo(1.09, 6);
  });

  it('uses a complete exact sample from the first captured map', () => {
    const m = computeMultiplier(
      baseSettings({ mapType: '6-mod', mountingModifiers: true }),
      [observedMap(8)],
    );
    expect(m.usesObservedMods).toBe(true);
    expect(m.observedModAverage).toBe(8);
    expect(m.observedSampleSize).toBe(1);
    expect(m.effectiveMods).toBe(8);
    expect(m.mountBonus).toBe(16);
  });

  it('includes exact zero-mod white maps in the observed average', () => {
    const maps = [0, 0, 0, 0, 0, 2, 2].map((count) => observedMap(count));
    const m = computeMultiplier(baseSettings({ mapType: '6-mod', mountingModifiers: true }), maps);
    expect(m.usesObservedMods).toBe(true);
    expect(m.observedSampleSize).toBe(7);
    expect(m.observedModAverage).toBeCloseTo(4 / 7, 8);
    expect(m.effectiveMods).toBeCloseTo(4 / 7, 8);
  });

  it('adds Risk modifiers after the observed average', () => {
    const maps = [4, 4, 5, 5].map((count) => observedMap(count));
    const m = computeMultiplier(baseSettings({
      mountingModifiers: true,
      scarabs: [{ name: 'Cartography Scarab of Risk', cost: 1 }],
    }), maps);
    expect(m.observedModAverage).toBe(4.5);
    expect(m.effectiveMods).toBe(6.5);
    expect(m.mountBonus).toBe(13);
  });

  it('falls back when coverage is incomplete or unidentified', () => {
    const settings = baseSettings({ mapType: '8-mod', mountingModifiers: true });
    expect(computeMultiplier(settings, [3, 4, 5, undefined].map((n) => observedMap(n))).effectiveMods).toBe(8);
    expect(computeMultiplier(settings, [3, 4, 5].map((n) => observedMap(n)).concat(observedMap(6, true))).usesObservedMods).toBe(false);
  });
});

describe('Thread and Ember investment', () => {
  const url = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAABgAAAgEAcXVxdQAA';
  const setup = baseSettings({ leagueName: 'Covens', atlasTreeUrl: url, baseMapCost: 0,
    threadSlots: [{ name: 'Abyss Thread', count: 8, price: 2 }, { name: 'Legion Thread', count: 7, price: 3 },
      { name: 'Breach Thread', count: 5, price: 1 }], ember: { name: 'Allflame Ember of Toads', price: 10 },
    atlasStatsRead: { schemaVersion: 1, sourceUrl: url, leagueName: 'Covens', readAt: '2026-11-23',
      calc: deriveAtlasCalcSettingsSnapshot([{ title: 'Map Device', stats: [
        'Map Device has 20% chance not to consume [Thread|Threads]',
        '5% increased effect of Explicit Modifiers on your Maps per different [Thread] used with Map',
      ] }]) },
  });
  it('prices paid units once per run, applies savings only to Threads and counts different types', () => {
    expect(deviceInvestment(setup)).toMatchObject({ paid: 20, effective: 20, types: 3, threadEffect: 15, emberCost: 10 });
    expect(computeCosts(setup, 2).totalInvest - computeCosts({ ...setup, threadSlots: [], ember: undefined }, 2).totalInvest)
      .toBeCloseTo(2 * (42 * 0.8 + 10));
    expect(deviceInvestment({ ...setup, atlasTreeUrl: '' })).toMatchObject({ threadCost: 42, threadEffect: 0 });
  });
  it('charges only the first slot, preserves dormant rows and restores them when the node is removed', () => {
    const imported = deviceInvestment({ threadSlots: [
      { name: 'Bestiary Thread', count: 8, granted: 2, price: 3 },
      { name: 'Breach Thread', count: 2, paused: true, price: 7 },
    ] });
    expect(imported).toMatchObject({ paid: 8, effective: 10, threadCost: 24, types: 1 });
    const calc = deriveAtlasCalcSettingsSnapshot([{ title: 'Unwavering Vision', stats: [
      'You can only apply one type of [Thread] to your Maps',
      'Your Maps with [Thread|Threads] applied gain 2 additional Threads, which can bypass the 8 Thread maximum',
    ] }]);
    const read = { ...setup.atlasStatsRead!, calc };
    const compact = deriveAtlasCalcSettingsSnapshot([{ title: 'Threads', stats: [
      'Your Maps with [Thread|Threads] applied gain 2 additional Threads,which can bypass the 8 Thread maximum',
    ] }]);
    expect(compact.threadRules?.freeThreads).toBe(2);
    expect(deviceInvestment({ ...setup, atlasStatsRead: read })).toMatchObject({ oneType: true, paid: 8, effective: 10, threadCost: 16, types: 1 });
    expect(deviceInvestment({ ...setup, atlasStatsRead: read, threadSlots: [{ name: '', count: 1, price: 0 }, setup.threadSlots![1]] }))
      .toMatchObject({ paid: 0, effective: 0, threadCost: 0 });
    expect(deviceInvestment(setup)).toMatchObject({ paid: 20, types: 3, oneType: false });
    expect(deviceInvestment({ ...setup, atlasStatsRead: read, threadSlots: setup.threadSlots!.slice(0, 1) }))
      .toMatchObject({ paid: 8, effective: 10, threadCost: 16, oneType: true });
  });
});

describe('Covens choices and explicit magnitude', () => {
  const url = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAABgAABAMAbz1xdfECcXUAAA==';
  const modifierStats = [
    '16% increased effect of Explicit Modifiers on your Maps', '6% increased effect of Explicit Modifiers on your Maps',
    '2% increased effect of Explicit Modifiers on your Maps per Explicit Modifier',
    '5% increased effect of Explicit Modifiers on your Maps per different Thread used with Map',
  ];
  const calc = deriveAtlasCalcSettingsSnapshot([{ title: 'Map modifiers', stats: modifierStats }]);
  const settings = baseSettings({ ...calc, atlasTreeUrl: url, leagueName: 'Covens',
    atlasStatsRead: { schemaVersion: 1, sourceUrl: url, leagueName: 'Covens', readAt: '', calc },
    atlasChoiceAnswers: { sourceUrl: url, leagueName: 'Covens', effects: { '28477': '49076', '61698': '9590' } },
    threadSlots: ['Expedition', 'Blight', 'Breach'].map(name => ({ name: name + ' Thread', count: 8, price: 0 })) });
  const copy = `Item Class: Maps
Rarity: Magic
Shocking Map (Tier 6)
--------
Atlas Drops: +17% (augmented)
Item Rarity: +9% (augmented)
Monster Pack Size: +6% (augmented)
--------
{ Corruption Implicit Modifier }
11(10-20)% increased Explicit Modifier magnitudes — Unscalable Value
--------
{ Prefix Modifier "Shocking" (Tier: 1) — 11% Increased }
Monsters deal 89(70-89)% extra Physical Damage as Lightning
--------
Corrupted`;
  it('reads two choice nodes from the copied allocation and scopes saved answers to its tree', () => {
    expect(allocatedChoiceNodes(url).map(n => n.name)).toEqual(expect.arrayContaining(['Malignant Modifiers', 'Merged Worlds']));
    expect(deriveShareTags(settings, [])).toContain('kalguur');
    expect(deriveShareTags({ ...settings, leagueName: 'Allflame' }, [])).not.toContain('kalguur');
    expect(allocatedChoiceNodes(url.replace('3.30', '3.29'))).toEqual([]);
    expect(allocatedChoiceNodes(url.slice(0, -8))).toEqual([]);
  });
  it('estimates the Shocking prefix with Mounting and Shaping the Valleys allocated', () => {
    const map = { ...parseMapClipboard(copy)!, id: 'shocking' };
    const shaping = deriveAtlasCalcSettingsSnapshot([{
      title: 'Map modifiers', stats: [...modifierStats, 'Your Maps have an additional random Modifier'],
    }]);
    const setup = { ...settings, atlasStatsRead: { ...settings.atlasStatsRead!, calc: shaping } };
    expect(setup.atlasStatsRead.calc).toMatchObject({ mountingModifiers: true, additionalRandomModifier: true });
    expect(map.explicitModCount).toBe(1);
    const effects = describeMapEffects(setup, map);
    expect(effects).toContain('Shaping the Valleys · one additional random map modifier');
    expect(effects).toContain('Monsters deal 160% extra Physical Damage as Lightning · prefix estimate from current setup');
  });

  it('applies local rounding first and selects the appropriate affix multiplier for each map', () => {
    const map = { ...parseMapClipboard(copy)!, id: 'fixture' };
    expect(map.corruptionModifiers).toEqual({ explicitMagnitude: 11 });
    expect(recoverExactModifierCount({ ...map, corruptionModifiers: undefined }).corruptionModifiers).toEqual(map.corruptionModifiers);
    expect(describeMapEffects(settings, map).join(' ')).toContain('160% extra Physical Damage');
    expect(describeMapEffects(settings, { ...map, rolledAffixes: map.rolledAffixes?.map(r => ({ ...r, side: 'Suffix' })) }).join(' ')).toContain('136% extra Physical Damage');
    const area = deriveAtlasCalcSettingsSnapshot([{ title: 'Maps', stats: [
      '15% increased Pack Size in your Maps', '13% increased Rarity of Items found in your Maps',
      '88% increased Maps found in your Maps', '5% increased Maps found in your Maps for each Explicit Modifier',
      '6% increased Threads found in your Maps', 'Incursions in your Maps have 4% increased Pack Size',
      '25% increased Magic Pack Size in your Maps',
    ] }]);
    expect(area).toMatchObject({ areaPackSize: 15, areaRarity: 13, increasedMapsFound: 88,
      mapsFoundPerExplicit: 5, increasedThreadsFound: 6 });
    const unknown = deriveAtlasCalcSettingsSnapshot([{ title: 'Maps', stats: [
      'Your Maps are opened with 5 additional random Unallocated Notable Atlas Passives',
      'Your Maps have an additional random Modifier',
      'Your Corrupted Rare Maps are modified unpredictably when opened',
    ] }]);
    expect(unknown).toMatchObject({ additionalRandomModifier: true, randomNotables: 5, rerollsCorruptedRare: true });
    const changed = { ...settings, atlasStatsRead: { ...settings.atlasStatsRead!, calc: unknown } };
    expect(describeMapEffects(changed, map).join(' ')).toContain('area effects unknown');
    expect(describeMapEffects(changed, map).join(' ')).not.toContain('Twist of Fate');
    expect(describeMapEffects(changed, { ...map, itemRarity: 'Rare' }).join(' ')).toContain('Twist of Fate');
    const eight = computeMultiplier(settings, [observedMap(8)]);
    expect(eight.multiplier).toBeCloseTo(1.53);
    expect(eight.prefixMultiplier).toBeCloseTo(1.78);
    expect(eight.suffixMultiplier).toBeCloseTo(1.53);
    expect(describeMapEffects(settings, { ...map, corruptionModifiers: { randomNotables: 8 } })).toEqual(['8 random unallocated notables · effects unknown']);
  });
});

describe('Covens item-to-area reward projections', () => {
  const url = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAABgAABAMAbz1xdfECcXUAAA==';
  const calc = deriveAtlasCalcSettingsSnapshot([{ title: 'Map modifiers', stats: [
    '16% increased effect of Explicit Modifiers on your Maps',
    '2% increased effect of Explicit Modifiers on your Maps per Explicit Modifier',
    '5% increased effect of Explicit Modifiers on your Maps per different Thread used with Map',
    '6% increased Rarity of Items found in your Maps', '7% increased Pack Size in your Maps',
    'Your Maps have an additional random Modifier',
  ] }]);
  const settings = baseSettings({ ...calc, atlasTreeUrl: url, leagueName: 'Covens',
    atlasStatsRead: { schemaVersion: 1, sourceUrl: url, leagueName: 'Covens', readAt: '', calc },
    atlasChoiceAnswers: { sourceUrl: url, leagueName: 'Covens', effects: { '28477': '49076' } },
    threadSlots: ['Expedition', 'Blight', 'Breach'].map(name => ({ name: name + ' Thread', count: 2, price: 0 })) });
  function map(values: number[], affixes: string[]) {
    const headers = ['Atlas Drops', 'Item Rarity', 'Monster Pack Size', 'More Maps', 'More Threads'];
    const raw = ['Item Class: Maps', 'Rarity: Rare', 'Fixture', 'Nightmare Map', '--------',
      ...values.map((n, i) => headers[i] + ': +' + n + '% (augmented)'), '--------', ...affixes].join('\n');
    return { ...parseMapClipboard(raw)!, id: 'fixture' };
  }
  const mixed = map([96, 99, 33, 40, 36], [
    '{ Prefix Modifier "Grasping" (Tier: 1) }', 'Monsters inflict 2 Grasping Vines on Hit',
    '{ Prefix Modifier "Savage" — Damage }', '25(22-25)% increased Monster Damage',
    '{ Prefix Modifier "Unwavering" — Life }', '28(25-30)% more Monster Life', 'Monsters cannot be Stunned — Unscalable Value',
    '{ Suffix Modifier "of Splinters" (Tier: 1) }', '25% chance for Rare Monsters to Fracture on death',
    '{ Suffix Modifier "of Deadliness" (Tier: 1) }', 'Monsters have 668(650-700)% increased Critical Strike Chance',
    '+71(70-75)% to Monster Critical Strike Multiplier',
    '{ Suffix Modifier "of Marking" (Tier: 1) }', 'Area contains patches of moving Marked Ground, inflicting random Marks',
  ]);
  const corrupted = map([84, 79, 31, 35, 113], [
    '{ Prefix Modifier "Afflicting" (Tier: 1) }', 'All Monster Damage can Ignite, Freeze and Shock',
    '(Ignite deals Fire Damage over time)', 'Monsters Ignite, Freeze and Shock on Hit',
    '{ Prefix Modifier "Empowered" — Elemental, Fire, Cold, Lightning, Ailment }',
    'Monsters have a 20% chance to Ignite, Freeze and Shock on Hit',
    '{ Prefix Modifier "Volatile" (Tier: 1) }', 'Rare Monsters have Volatile Cores',
    '{ Suffix Modifier "of Domination" (Tier: 1) }', 'Unique Monsters have a random Shrine Buff',
    '{ Suffix Modifier "of Penetration" (Tier: 1) }', 'Monster Damage Penetrates 15% Elemental Resistances',
    '{ Suffix Modifier "of Miring" — Attack }', 'Monsters have 50% increased Accuracy Rating',
    'Players have -20% to amount of Suppressed Spell Damage Prevented', '--------', 'Corrupted',
  ]);
  it.each([[mixed, [144, 152, 56, 67, 51]], [corrupted, [126, 123, 53, 50, 189]]] as const)(
    'reconciles all five item totals and floors each reward separately', (item, expected) => {
      const { tiles, issues } = covensProjectionTiles(settings, [item]);
      expect(issues).toEqual([]);
      expect(covensRewardKeys.map(key => tiles[key]?.avg)).toEqual(covensRewardKeys.map(key => item[key]));
      expect(covensRewardKeys.map(key => tiles[key]?.proj)).toEqual(expected);
    });
  it('reconciles the observed opening with one unscaled Magnifying roll', () => {
    const { tiles } = covensProjectionTiles(settings, [corrupted]);
    const opening = COVENS_AFFIXES.find(row => row.pool === 'uber' && row.name === 'Magnifying')!.rewards;
    expect([opening.atlasDrops, opening.rarity, opening.pack, opening.maps ?? 0, opening.threads ?? 0]
      .map((extra, i) => tiles[covensRewardKeys[i]]!.proj + extra)).toEqual([145, 179, 60, 50, 189]);
  });
  it('gives actionable diagnostics for unsupported copies, mismatched totals and stale trees', () => {
    const incomplete = { ...mixed, rawText: mixed.rawText!.replace('"Savage"', '"Unknown"') };
    const unknown = covensProjectionTiles(settings, [incomplete]);
    const affected = { ...incomplete, name: 'Affected', id: 'private-session-file.json',
      rawText: incomplete.rawText!.replace('Fixture', 'Affected') };
    const report = covensProjectionTiles(settings, [mixed, affected]);
    expect(report.report).toBe(`WraeclastLedger ${version} · Game data r${getManifest().revision}\n\n` + report.issues.join('\n') + '\n\n' + affected.rawText);
    expect(report.report).not.toContain(affected.id);
    expect(report.report).not.toContain(mixed.rawText!);
    expect(covensProjectionTiles(settings, [mixed]).report).toBe('');
    expect(unknown.issues.join(' ')).toContain('Ledger could not match Unknown');
    expect(unknown.tiles.moreThreads?.proj).toBe(51);
    expect(unknown.tiles.atlasDrops).toMatchObject({ avg: 96, proj: undefined });
    const mismatch = covensProjectionTiles(settings, [{ ...mixed, rarity: 98 }]);
    expect(mismatch.issues).toEqual(['Fixture · Rarity — Copied 98%, but Ledger accounts for 99%. Please report this map copy.']);
    expect(mismatch.tiles.rarity?.proj).toBeUndefined();
    expect(mismatch.tiles.moreMaps?.proj).toBe(67);
    const stale = covensProjectionTiles({ ...settings, atlasStatsRead: undefined }, [mixed]);
    expect(stale.setupWarning?.title).toBe('Sync Atlas setup');
    expect(stale.issues).toEqual([]);
    expect(stale.report).toBe('');
    expect(stale.tiles.moreMaps?.proj).toBeUndefined();
    const hidden = covensProjectionTiles(settings, [{ ...mixed, isUnidentified: true, explicitModCount: undefined, rawText: '' }]);
    expect(hidden.issues.join(' ')).toContain('unidentified');
    expect(hidden.tiles.atlasDrops).toMatchObject({ avg: 96, proj: undefined });
  });
  it('counts readable zeroes, excludes missing observations, and averages after each map is projected', () => {
    const plain = map([0, 0, 0, 0], []);
    const normal = { ...plain, explicitModCount: 0, itemRarity: 'Normal' };
    const missing = { ...plain, atlasDrops: undefined, moreThreads: undefined };
    const { tiles } = covensProjectionTiles(settings, [mixed, normal, missing]);
    expect(tiles.moreThreads).toMatchObject({ avg: 18, proj: undefined, count: 2 });
    expect(covensProjectionTiles(settings, [missing]).tiles.moreThreads).toBeUndefined();
    expect(covensProjectionTiles(settings, [{ ...mixed, atlasDrops: undefined, moreThreads: undefined, rawText: 'Item Quantity: +90%' }])).toEqual({ tiles: {}, issues: [], report: '' });
  });
  it('keeps recorded Thread quality out of affix scaling', () => {
    const { tiles } = covensProjectionTiles(settings, [{ ...mixed, qualityType: 'Threads', quality: 20, moreThreads: 86 }]);
    expect(tiles.moreThreads).toMatchObject({ avg: 86, proj: 101 });
  });
  it('distinguishes a missing header from an explicit zero in a partial copy', () => {
    const partial = mixed.rawText!.split('{ Prefix Modifier')[0].replace(/^More Maps:.*\n/m, '');
    const tiles = (raw: string) => covensProjectionTiles(settings, [{ ...parseMapClipboard(raw)!, id: 'partial' }]).tiles;
    expect(tiles(partial).moreMaps).toBeUndefined();
    expect(tiles(partial).moreThreads).toMatchObject({ avg: 36, proj: undefined });
    expect(tiles(partial + '\nMore Maps: +0%').moreMaps).toMatchObject({ avg: 0, proj: undefined });
  });
  it('round-trips every top-tier and uber-tier record, including overlapping names and roll ranges', () => {
    expect(COVENS_AFFIXES.filter(row => row.pool === 'top')).toHaveLength(87);
    expect(COVENS_AFFIXES.filter(row => row.pool === 'uber')).toHaveLength(47);
    for (const row of COVENS_AFFIXES) {
      const r = row.rewards;
      const values = [r.atlasDrops, r.rarity, r.pack, r.maps ?? 0, r.threads ?? 0];
      const item = map(values, ['{ ' + row.side + ' Modifier "' + row.name + '" }',
        ...row.stats.map(line => line.replace(/\((-?\d+)--?\d+\)/g, '$1$&'))]);
      const { tiles, issues } = covensProjectionTiles(settings, [item]);
      expect(issues).toEqual([]);
      const scale = computeMultiplier(settings, [item]);
      const percent = Math.round((row.side === 'Prefix' ? scale.prefixMultiplier : scale.suffixMultiplier) * 100);
      for (const [index, key] of covensRewardKeys.entries()) {
        const flat = key === 'rarity' ? 6 : key === 'packSize' ? 7 : 0;
        expect(tiles[key], row.id).toMatchObject({ avg: values[index],
          proj: Math.floor(values[index] * percent / 100) + flat });
      }
    }
  });
  it('matches the visible lines on an advanced item copy without requiring internal ground stats', () => {
    const item = map([39, 25, 29, 0, 0], [
      '{ Prefix Modifier "Antagonist\'s" (Tier: 1) }',
      '39(35-45)% increased number of Rare Monsters', 'Rare Monsters each have 1 additional Modifier',
      '{ Suffix Modifier "of Decaying" (Tier: 1) }', 'Area contains Unstable Tentacle Fiends',
      '{ Suffix Modifier "of Ice" }', 'Area has patches of Chilled Ground',
    ]);
    const result = covensProjectionTiles(settings, [item]);
    expect(result.issues).toEqual([]);
    expect(covensRewardKeys.every(key => result.tiles[key]?.proj !== undefined)).toBe(true);
    const unknown = { ...item, rawText: item.rawText!.replace('Area has patches of Chilled Ground', 'Unknown ground effect') };
    expect(covensProjectionTiles(settings, [unknown]).report).toContain('could not match of Ice');
  });
  it('reconciles two overlapping variants using attainable rarity totals on both modifier sides', () => {
    const lines = [
      '{ Prefix Modifier "Fleet" }', '27% increased Monster Movement Speed',
      '40% increased Monster Attack Speed', '40% increased Monster Cast Speed',
      '{ Suffix Modifier "of Impotence" }', 'Players have 25% less Area of Effect',
    ];
    for (const [prefix, suffix] of [[11, 35], [28, 8]]) {
      const item = map([32, prefix + suffix, 12, 0, 0], lines);
      const { tiles, issues } = covensProjectionTiles(settings, [item]);
      const scale = computeMultiplier(settings, [item]);
      expect(issues).toEqual([]);
      expect(tiles.rarity?.proj).toBe(6 + Math.floor(prefix * Math.round(scale.prefixMultiplier * 100) / 100)
        + Math.floor(suffix * Math.round(scale.suffixMultiplier * 100) / 100));
    }
    const impossible = covensProjectionTiles(settings, [map([32, 45, 12, 0, 0], lines)]);
    expect(impossible.issues.length).toBeGreaterThan(0);
    expect(impossible.tiles.rarity?.proj).toBeUndefined();
  });
});
