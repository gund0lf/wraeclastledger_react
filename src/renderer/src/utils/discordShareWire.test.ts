import { describe, expect, it } from 'vitest';
import { buildAuthorSubmission } from '../../../shared/authorSubmission';
import type { DiscordImport } from './parseDiscordExport';
import { parseDiscordExport } from './parseDiscordExport';
import {
  buildDiscordSharePayload,
  decodeDiscordSharePayload,
  decodeDiscordShareWire,
  DISCORD_SHARE_BROTLI_PREFIX,
  DISCORD_SHARE_COMMAND_MAX,
  DISCORD_SHARE_WIRE_MAX,
  DISCORD_SHARE_WIRE_PREFIX,
  encodeDiscordShareWire,
} from './discordShareWire';
import { expandCompactShareLootSummary, type LootSummary } from './lootSummary';
import { strToU8, zlibSync } from 'fflate';
import legacyCovens from './fixtures/legacy-covens-1.0.99.json';
import memoryStrandsFixtures from './fixtures/memory-strands-share.json';
import { decodeLootSummary, encodeLootSummary } from './lootSummary';
import {
  manualLootIdentityCategory,
  manualLootIdentityName,
  type ManualLootIdentity,
} from '../../../shared/manualLoot';
import {
  decodeDiscordShareBrotli,
  DISCORD_SHARE_BROTLI_TOKEN_MAX,
  encodeDiscordShareBrotli,
} from '../../../main/discordShareCompression';

it('round trips optional strategy searches alongside the original run regex', () => {
  const pair = { potential: '"potential"', keeper: '"keeper"' };
  const entry = parsed({rareRegexes:pair});
  const wire = buildDiscordSharePayload(entry);
  expect(decodeDiscordSharePayload(wire)).toMatchObject({rareRegexes:pair,runRegex:entry.runRegex});
});

it('reads a 1.0.99 Covens share without inferring structured setup from its notes', () => {
  const parsed = decodeDiscordSharePayload(decodeDiscordShareBrotli(legacyCovens.wl3));
  expect(parsed).toMatchObject({ league: 'Covens', mapCount: 6, deliOrbType: 'Fine', deliOrbQty: 3 });
  expect(parsed?.covens ?? null).toBeNull();
});

const lootSummary = (): LootSummary => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    name: `Valuable item ${index + 1}`,
    category: 'Currency' as const,
    source: 'wealthyexile' as const,
    quantity: index + 1,
    value: 1000 - index,
    tab: 'currency',
  }));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const reportedReturn = 97921.5;
  return {
    version: 1,
    rowLimit: 30,
    rows,
    categories: [{ category: 'Currency', value: total }],
    hasBaseline: true,
    csvPositive: total,
    csvNegative: 0,
    csvNet: reportedReturn,
    csvAdjustment: reportedReturn - total,
    inventoryFlow: total,
    marketRevaluation: 0,
    manualTotal: 0,
    gemCorrection: 0,
    investmentCorrection: 0,
    reportedReturn,
    omittedCsvRows: 0,
    omittedCsvValue: 0,
    omittedManualRows: 0,
    omittedManualValue: 0,
  };
};

const parsed = (over: Partial<DiscordImport> = {}): DiscordImport => ({
  mapCount: 37,
  mapType: '6-mod',
  multiplier: 1.63,
  observedModAverage: 5.8,
  observedModSampleSize: 37,
  observedDelirium: {
    sampleSize: 37,
    levelCounts: [{ percentage: 100, count: 37 }],
    rewardCounts: [
      { name: 'Jewellery', count: 74 },
      { name: 'Armour', count: 37 },
    ],
  },
  avgQuant: 81,
  avgRarity: 62,
  avgPack: 44,
  avgCurr: 112,
  perMapCost: 2289.3,
  totalInvest: 84705,
  totalReturn: 97921.5,
  netProfit: 13216.5,
  divPerMap: 1.661,
  divPrice: 215,
  chisel: 'Avarice',
  chiselPrice: 700,
  runRegex: '"urr.*(1[1-9].|[2-9]..)%" "ack.*([4-9].|\\d..)%"',
  slamRegex: '"(urr.*([8-9].|\\d..)%|ack.*([3-9].|\\d..)%)"',
  scarabs: [
    'Breach Scarab of Instability',
    'Breach Scarab of Instability',
    'Scarab of Wisps',
    'Cartography Scarab of Risk',
    'Horned Scarab of Bloodlines',
  ],
  scarabCosts: [4, 4, 5, 185, 562],
  atlasTreeUrl: 'https://pathofpathing.com/?v=3.29.0-atlas#AAAABgAALy0BABsGhglKDr4SSB_EJ4ovRjpGRj5G20jS',
  strategyName: 'Juiced T16.5 Breach',
  strategyNotes: '',
  typeTags: ['originator', 'breach', 'cartography', 'astrolabe-templar'],
  deliOrbQty: 4,
  deliOrbType: 'Armoursmith',
  deliOrbPrice: 70,
  astroType: 'Templar Astrolabe',
  astroCount: 55,
  astroPrice: 5,
  excludedDrops: [{ name: 'Chaos Orb', value: 55 }],
  gemInfo: { count: 77, buy: 38500, sell: 192500, net: 154000 },
  isGroupPlay: true,
  groupSize: 3,
  sessionMinutes: 245,
  atlasPoints: 138,
  atlasPointsMax: 138,
  league: 'Allflame',
  updateStrategyId: null,
  operation: 'share',
  operationError: null,
  evidenceTargetStrategyId: null,
  evidenceExpectedRevision: null,
  evidenceRunKey: null,
  evidenceRunStartedAt: null,
  evidenceRunEndedAt: null,
  setupFingerprint: null,
  gameDataRevision: 3,
  gameDataPatchVersion: '3.29',
  multiplyingModifiersAllocated: true,
  multiplyingModifiersFragmentCount: 5,
  lootSummary: lootSummary(),
  lootSummaryInvalid: false,
  ...over,
});

const highEntropyLootSummary = (): LootSummary => {
  const structured: ManualLootIdentity[] = [
    { kind: 'quality-base', equipmentGroup: 'weapon', base: 'Psychotic Axe', quality: 30, influence: 'Elder' },
    { kind: 'quality-base', equipmentGroup: 'weapon', base: 'Eventuality Rod', quality: 28, influence: 'Shaper' },
    { kind: 'quality-base', equipmentGroup: 'armour', base: 'Twilight Regalia', quality: 30, influence: 'Crusader' },
    { kind: 'quality-base', equipmentGroup: 'armour', base: 'Runic Gauntlets', quality: 29, influence: 'Warlord' },
    { kind: 'chart', chart: 'Chart (Brine King\'s Domain)' },
    { kind: 'chart', chart: 'Chart (Unremarkable Seabed)' },
    { kind: 'chart', chart: null },
    { kind: 'syndicate-reward', member: 'Aisling Laffrey', reward: 'Veiled equipment', equipmentGroup: 'armour', base: 'Sacrificial Garb' },
    { kind: 'syndicate-reward', member: 'Cameria the Coldblooded', reward: 'League currency cache', equipmentGroup: 'accessory' },
    { kind: 'syndicate-reward', member: 'It That Fled', reward: 'Breach crafting reward', equipmentGroup: 'weapon', base: 'Accumulator Wand' },
    { kind: 'syndicate-reward', member: 'Vorici', reward: 'White socket bench', equipmentGroup: 'armour' },
  ];
  const manualRows = [
    ...structured.map((identity, index) => ({
      name: index === 0 ? 'Psychotic Axe' : manualLootIdentityName(identity),
      category: manualLootIdentityCategory(identity),
      source: 'manual' as const,
      quantity: index + 1,
      value: 9100.7 - index * 337.3,
      note: index % 3 === 0 ? `Observed in review batch ${index + 11}` : undefined,
      identity,
    })),
    ...[
      ['Reflecting Mist of the Azure Horizon', 'League'],
      ['Enshrouding Crystal of Unmaking', 'League'],
      ['Unidentified Reliquary Key from the Deep', 'Fragments'],
      ['Perfectly Rolled Prismatic Tincture', 'League'],
      ['Double-Corrupted Awakened Support Gem', 'Gems'],
      ['Synthesised Amethyst Ring with Fracture', 'Other'],
    ].map(([name, category], index) => ({
      name, category: category as LootSummary['rows'][number]['category'],
      source: 'manual' as const,
      quantity: index + 2,
      value: 4300.9 - index * 211.7,
      note: `Manual valuation note ${String.fromCharCode(65 + index)}-${index * 7919}`,
    })),
  ];
  const csvRows = [
    ['Divine Orb', 'Currency'], ['Maven\'s Chisel of Avarice', 'Currency'],
    ['Valdo\'s Puzzle Box', 'League'], ['The Apothecary', 'Divination Cards'],
    ['Incandescent Invitation', 'Fragments'], ['Nameless Beast of the Fen', 'Beasts'],
    ['Awakened Enlighten Support', 'Gems'], ['Sacred Crystallised Lifeforce', 'Currency'],
    ['Reliquary Scarab of Vision', 'Scarabs'], ['Simulacrum Splinter', 'Fragments'],
    ['Tainted Mythic Orb', 'Currency'], ['Oil Extractor', 'Oils'],
    ['Doryani\'s Machinarium Map', 'Maps'],
  ].map(([name, category], index) => ({
    name,
    category: category as LootSummary['rows'][number]['category'],
    source: 'wealthyexile' as const,
    quantity: index + 3,
    value: 7800.5 - index * 286.4,
    tab: `Tracked stash ${String.fromCharCode(65 + index)}-${index * 3571}`,
  }));
  const rows = [...manualRows, ...csvRows];
  const categoryTotals = new Map<LootSummary['rows'][number]['category'], number>();
  for (const row of rows) {
    categoryTotals.set(row.category, (categoryTotals.get(row.category) ?? 0) + row.value);
  }
  const csvPositive = csvRows.reduce((sum, row) => sum + row.value, 0);
  const manualTotal = manualRows.reduce((sum, row) => sum + row.value, 0);
  const csvNegative = -1327.6;
  const csvAdjustment = 43.2;
  const csvNet = csvPositive + csvNegative + csvAdjustment;
  const marketRevaluation = 819.4;
  const gemCorrection = 750.5;
  const investmentCorrection = 225.2;
  return {
    version: 1,
    rowLimit: 30,
    rows,
    categories: [...categoryTotals].map(([category, value]) => ({ category, value })),
    hasBaseline: true,
    csvPositive, csvNegative, csvNet, csvAdjustment,
    inventoryFlow: csvNet - marketRevaluation - csvAdjustment,
    marketRevaluation,
    manualTotal,
    gemCorrection,
    investmentCorrection,
    reportedReturn: csvNet + manualTotal + gemCorrection + investmentCorrection,
    omittedCsvRows: 7,
    omittedCsvValue: 0,
    omittedManualRows: 0,
    omittedManualValue: 0,
  };
};

describe('compact Discord share wire', () => {
  it.each(memoryStrandsFixtures)('keeps pinned client/bot strand fixture $memoryStrands lossless', (fixture) => {
    const loot = fixture.summary as LootSummary;
    expect(encodeLootSummary(loot)).toBe(fixture.lootToken);
    expect(decodeLootSummary(fixture.lootToken)).toEqual(loot);
    const source = decodeDiscordShareWire(fixture.wl2)!;
    expect(source.lootSummary).toEqual(loot);
    expect(encodeDiscordShareWire(source)).toBe(fixture.wl2);
    expect(decodeDiscordSharePayload(decodeDiscordShareBrotli(fixture.wl3))?.lootSummary).toEqual(loot);
    expect(decodeDiscordSharePayload(buildDiscordSharePayload(source))?.lootSummary).toEqual(loot);
  });

  it('keeps 30 strand-bearing quality bases lossless and within the existing transport gates', () => {
    const loot = lootSummary();
    loot.rows = Array.from({ length: 30 }, (_, index) => {
      const identity: ManualLootIdentity = {
        kind: 'quality-base', equipmentGroup: 'weapon', base: 'Kinetic Wand', quality: 27,
        memoryStrands: index === 0 ? 0 : index === 29 ? 100 : 40,
        ...(index % 2 ? { influence: 'Elder' as const } : {}),
      };
      return { name: manualLootIdentityName(identity), category: 'Other', source: 'manual',
        quantity: 1, value: 120, identity };
    });
    Object.assign(loot, {
      categories: [{ category: 'Other', value: 3600 }],
      csvPositive: 0, csvNegative: 0, csvNet: 0, csvAdjustment: 0, inventoryFlow: 0,
      manualTotal: 3600, reportedReturn: 3600,
    });
    const source = parsed({ lootSummary: loot, totalReturn: 3600, totalInvest: 0, netProfit: 3600 });
    const token = encodeDiscordShareBrotli(buildDiscordSharePayload(source));
    expect(token.length).toBeLessThanOrEqual(DISCORD_SHARE_WIRE_MAX);
    expect(decodeDiscordSharePayload(decodeDiscordShareBrotli(token))?.lootSummary).toEqual(loot);
    expect(decodeDiscordShareWire(encodeDiscordShareWire(source))?.lootSummary).toEqual(loot);
  });

  it.each([5, 6, 7])('imports v%s unchanged without treating metadata as recognition or load authority', (version) => {
    const source = parsed(), core = buildDiscordSharePayload(source);
    const meta = { author: { name: 'Example', registration_id: '11111111-1111-4111-8111-111111111111' },
      expected_revision: null, confirmation_request_id: '22222222-2222-4222-8222-222222222222',
      ...(version >= 6 ? { share_intent_id: '33333333-3333-4333-8333-333333333333' } : {}),
      ...(version === 7 ? { draft_revision: 2 } : {}) };
    const payload = buildAuthorSubmission(core, meta);
    expect(JSON.parse(payload)[0]).toBe(version);
    expect(() => encodeDiscordShareBrotli(payload)).toThrow();
    const decoded = decodeDiscordSharePayload(decodeDiscordShareBrotli(encodeDiscordShareBrotli(payload, true)));
    // Import's Brotli branch must preserve the same data as its legacy parser.
    const importedCore = parseDiscordExport(encodeDiscordShareWire(source));
    expect(importedCore).toEqual({ ...source, slamRegex: '' });
    expect(decoded).toEqual(importedCore);
    expect(decoded).toEqual(decodeDiscordSharePayload(core));
    expect(decoded).not.toHaveProperty('author');
    expect(decoded).not.toHaveProperty('share_intent_id');
    expect(decoded).not.toHaveProperty('draft_revision');
    expect(decodeDiscordSharePayload(JSON.stringify([version, JSON.parse(core), { ...meta, reader_secret: 'forbidden' }]))).toBeNull();
    expect(decodeDiscordSharePayload(JSON.stringify([version, [version, JSON.parse(core), meta], meta]))).toBeNull();
  });

  it('round-trips the Brotli schema-v4 transport through the strict legacy validator', () => {
    expect(DISCORD_SHARE_BROTLI_TOKEN_MAX).toBe(DISCORD_SHARE_COMMAND_MAX);
    const source = parsed();
    const token = encodeDiscordShareBrotli(buildDiscordSharePayload(source));
    expect(token.startsWith(DISCORD_SHARE_BROTLI_PREFIX)).toBe(true);
    expect(decodeDiscordSharePayload(decodeDiscordShareBrotli(token))).toEqual({
      ...source,
      slamRegex: '',
    });
  });

  it('rejects malformed or oversized Brotli IPC inputs', () => {
    expect(() => encodeDiscordShareBrotli('[]')).toThrow(/unsupported schema/);
    expect(() => decodeDiscordShareBrotli('wl3.not-compressed')).toThrow();
    expect(() => decodeDiscordShareBrotli(
      `wl3.${'a'.repeat(DISCORD_SHARE_BROTLI_TOKEN_MAX)}`,
    )).toThrow(/outside the allowed size/);
  });

  it('keeps a varied 30-row / 17-manual evidence share inside a normal Discord message', () => {
    const loot = highEntropyLootSummary();
    const source = parsed({
      mapCount: 500,
      observedModSampleSize: 500,
      totalReturn: loot.reportedReturn,
      lootSummary: loot,
      atlasTreeUrl: 'https://pathofpathing.com/?v=3.29.0-atlas#AAAABgAANi0IBoYJSgx-Flga5iHcJ4oq0S9GQYxGPkfPSCJPC1GCUqJW5mLVcXV2OndReOqAEIKKhlmP1JGMm9idh6OFtyu4drzQwabExsbQ1tvcTeN86dPsjPJM9rf98P7XV61kkGUkf-6Qk7SE4jnq3XF1AAA',
      strategyName: 'Copenation Astrolabe Delirium Expedition',
      strategyNotes: 'Prices captured after the final map; manual rows were reviewed against the Return snapshot.',
    });
    const legacy = encodeDiscordShareWire(source);
    const payloadJson = buildDiscordSharePayload(source);
    const compactLoot = (JSON.parse(payloadJson) as unknown[])[10];
    const firstStructuredRow = (compactLoot as unknown[][][])[0][0] as unknown[];
    expect(firstStructuredRow[0]).toBe(3);
    expect(firstStructuredRow.at(-1)).toEqual([0, 0, 'Psychotic Axe', 30, 2]);
    const normalizedLoot = expandCompactShareLootSummary(compactLoot, loot.reportedReturn);
    expect(normalizedLoot).not.toBeNull();
    const token = encodeDiscordShareBrotli(payloadJson);
    expect(token.length).toBeLessThan(legacy.length);
    expect(token.length).toBeLessThanOrEqual(DISCORD_SHARE_WIRE_MAX);
    expect(decodeDiscordSharePayload(decodeDiscordShareBrotli(token))).toEqual({
      ...source,
      lootSummary: normalizedLoot,
      slamRegex: '',
    });
  });
  it('round-trips the full share contract and remains under one Discord message', () => {
    const source = parsed();
    const wire = encodeDiscordShareWire(source);
    const expected = { ...source, slamRegex: '' };
    expect(wire.startsWith(DISCORD_SHARE_WIRE_PREFIX)).toBe(true);
    expect(wire.length).toBeLessThanOrEqual(DISCORD_SHARE_WIRE_MAX);
    expect(decodeDiscordShareWire(wire)).toEqual(expected);
    expect(parseDiscordExport(wire)).toEqual(expected);
  });

  it('retains a negative profit/map through both compact import formats', () => {
    const source = parsed({ divPerMap: -0.5 });
    expect(parseDiscordExport(encodeDiscordShareWire(source))?.divPerMap).toBe(-0.5);
    expect(decodeDiscordSharePayload(buildDiscordSharePayload(source))?.divPerMap).toBe(-0.5);
  });

  it('keeps a 500-map strategy with bounded top-30 evidence inside one message', () => {
    const wire = encodeDiscordShareWire(parsed({
      mapCount: 500,
      observedModSampleSize: 500,
      sessionMinutes: 900,
    }));
    expect(wire.length).toBeLessThanOrEqual(DISCORD_SHARE_WIRE_MAX);
    expect(decodeDiscordShareWire(wire)).toMatchObject({
      mapCount: 500,
      observedModSampleSize: 500,
      sessionMinutes: 900,
      observedDelirium: {
        sampleSize: 37,
        levelCounts: [{ percentage: 100, count: 37 }],
      },
    });
  });

  it('keeps observed Delirium separate from configured Orb setup', () => {
    const decoded = decodeDiscordShareWire(encodeDiscordShareWire(parsed({
      deliOrbQty: 0,
      deliOrbType: '',
      deliOrbPrice: 0,
      observedDelirium: {
        sampleSize: 37,
        levelCounts: [{ percentage: 100, count: 37 }],
        rewardCounts: [{ name: 'Jewellery', count: 74 }],
      },
    })));
    expect(decoded).toMatchObject({
      deliOrbQty: 0,
      deliOrbType: '',
      deliOrbPrice: 0,
      observedDelirium: {
        sampleSize: 37,
        levelCounts: [{ percentage: 100, count: 37 }],
        rewardCounts: [{ name: 'Jewellery', count: 74 }],
      },
    });
  });

  it('keeps legacy schema-v2 compact submissions readable', () => {
    const legacyPayload = [
      2,
      0,
      [10, 6, 1, null, 80, 60, 40, 0],
      [10, 100, 200, 100, 0.1, 200],
      ['None', 0, [], 0, '', 0, '', 0, 0],
      ['', null, null],
      ['Allflame', null, '', null, null],
      ['Legacy compact strategy', '', []],
      [0, null, [], null],
      [''],
      null,
      null,
    ];
    const encoded = zlibSync(strToU8(JSON.stringify(legacyPayload)), { level: 9 });
    let binary = '';
    for (const byte of encoded) binary += String.fromCharCode(byte);
    const wire = `${DISCORD_SHARE_WIRE_PREFIX}${btoa(binary)
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
    expect(decodeDiscordShareWire(wire)).toMatchObject({
      mapCount: 10,
      strategyName: 'Legacy compact strategy',
      observedDelirium: null,
    });
  });

  it('infers the exact observed sample and omits derived Slam data', () => {
    const decoded = decodeDiscordShareWire(encodeDiscordShareWire(parsed()));
    expect(decoded).toMatchObject({
      observedModAverage: 5.8,
      observedModSampleSize: 37,
      slamRegex: '',
    });

    const partial = decodeDiscordShareWire(encodeDiscordShareWire(parsed({
      observedModSampleSize: 12,
    })));
    expect(partial).toMatchObject({
      observedModAverage: null,
      observedModSampleSize: null,
    });
  });

  it('round-trips update and evidence operation provenance', () => {
    const update = parsed({
      operation: 'update',
      updateStrategyId: '11111111-2222-4333-8444-555555555555',
    });
    expect(decodeDiscordShareWire(encodeDiscordShareWire(update))).toMatchObject({
      operation: 'update',
      updateStrategyId: '11111111-2222-4333-8444-555555555555',
    });

    const evidence = parsed({
      operation: 'evidence',
      evidenceTargetStrategyId: '11111111-2222-4333-8444-555555555555',
      evidenceExpectedRevision: 7,
      evidenceRunKey: `sha256-v1:${'a'.repeat(64)}`,
      evidenceRunStartedAt: '2026-08-15T01:00:00.000Z',
      evidenceRunEndedAt: '2026-08-15T02:00:00.000Z',
      setupFingerprint: `sha256-v1:${'b'.repeat(64)}`,
    });
    expect(decodeDiscordShareWire(encodeDiscordShareWire(evidence))).toMatchObject({
      operation: 'evidence',
      evidenceTargetStrategyId: '11111111-2222-4333-8444-555555555555',
      evidenceExpectedRevision: 7,
      evidenceRunKey: `sha256-v1:${'a'.repeat(64)}`,
      setupFingerprint: `sha256-v1:${'b'.repeat(64)}`,
    });
  });

  it('accepts a fenced token but rejects malformed, oversized, and invalid operations', () => {
    const wire = encodeDiscordShareWire(parsed());
    expect(decodeDiscordShareWire(`\`\`\`\n${wire}\n\`\`\``)).not.toBeNull();
    expect(decodeDiscordShareWire('wl2.not-valid-compressed-data')).toBeNull();
    expect(decodeDiscordShareWire(`wl2.${'a'.repeat(DISCORD_SHARE_WIRE_MAX)}`)).toBeNull();
    expect(() => encodeDiscordShareWire(parsed({ operation: null }))).toThrow(/operation/i);
  });

  it('preserves newlines only in notes and keeps reconstructed field boundaries', () => {
    const injected = encodeDiscordShareWire(parsed({
      strategyNotes: 'safe\nLeague: Standard',
    }));
    expect(parseDiscordExport(injected)).toMatchObject({ strategyNotes: 'safe\nLeague: Standard', league: parsed().league });
    expect(decodeDiscordShareWire(encodeDiscordShareWire(parsed({ strategyName: 'unsafe\nLeague: Standard' })))).toBeNull();
  });
});

it('round trips Covens through authored Brotli and refuses inconsistent observations', () => {
  const field = {version:1 as const, threads:[{slot:1,id:'bestiary-thread',paid:2,granted:1,paused:false,price_each:null}],
    atlas_drops:{sum:60,count:1},more_threads:null,atlas:null,ember:null,
    orbs:[{id:'deli-threaded',used:5,price_each:{unit:'chaos' as const,amount:2}}],
    delirium:null,encounters:{readable:1,unknown:0,confirmed:{mirage:1,beyond:0,sentinel:0,delirium:0,wildwood:0}}};
  const imported = parsed({ league:'Covens', gameDataPatchVersion:'3.30', mapCount:1,
    scarabs:[], scarabCosts:[], deliOrbQty:0, observedDelirium:null, lootSummary:null });
  const core = buildDiscordSharePayload(imported,field);
  const envelope = buildAuthorSubmission(core,{author:{name:'Example',registration_id:null},expected_revision:null,confirmation_request_id:null});
  const decoded = decodeDiscordSharePayload(decodeDiscordShareBrotli(encodeDiscordShareBrotli(envelope,true)));
  expect(decoded?.covens).toEqual(field);
  const invalid = JSON.parse(core);
  invalid[12].encounters.unknown = 5;
  expect(decodeDiscordSharePayload(JSON.stringify(invalid))).toBeNull();
});
