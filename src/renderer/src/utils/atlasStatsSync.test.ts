import { describe, expect, it } from 'vitest';
import { applyAtlasStatsSyncPatch, buildAtlasStatsSyncPatch, hasCurrentAtlasStatsRead } from './atlasStatsSync';
import { readAllocatedNodeIds } from '../../../shared/atlasStats';
import { allocatedChoiceNodes, currentChoiceEffects } from './atlasChoices';
import { decodeSessionPayload, encodeSessionPayload } from '../repository/sessionPayloadCodec';
import { computeCosts, computeMultiplier } from './profit';
import { covensProjectionTiles } from './covensProjections';
import { parseMapClipboard } from './mapParser';
import { sameAtlasTree } from './atlasUrl';
import { buildCovensShare } from './covensShare';
import { buildDiscordExport } from './discordExport';
import { parseDiscordExport } from './parseDiscordExport';
import { buildDiscordSharePayload, decodeDiscordSharePayload } from './discordShareWire';
import { useSessionStore, DEFAULT_SETTINGS } from '../store/useSessionStore';

const url = 'https://pathofpathing.com/?v=3.29.0-atlas#AAAABgAAQzIQBJgJ';

describe('Atlas setup sync', () => {
  it('builds Calc, Run Statistics, tags, and durable identity from one read', () => {
    const patch = buildAtlasStatsSyncPatch([{
      title: 'Map Modifiers',
      stats: [
        '12% increased effect of Explicit Modifiers on your Maps',
        '2% increased effect of Explicit Modifiers on your Maps per Explicit Modifier',
      ],
    }, {
      title: 'Bestiary',
      stats: ['Your Maps have +100% chance to contain Einhar'],
    }], url, 'Allflame', '2026-08-27T12:00:00.000Z');

    expect(patch).toMatchObject({
      smallNodesAllocated: 6,
      mountingModifiers: true,
      multiplyingModifiersAllocated: false,
      bestiaryAtlasSetup: { additionalEinharChancePct: 100 },
      atlasStatsRead: {
        schemaVersion: 1,
        sourceUrl: url,
        leagueName: 'Allflame',
        readAt: '2026-08-27T12:00:00.000Z',
        calc: {
          smallNodesAllocated: 6,
          mountingModifiers: true,
          multiplyingModifiersAllocated: false,
        },
      },
    });
  });

  it('requires the current URL and league to match the successful read', () => {
    const patch = buildAtlasStatsSyncPatch([], url, 'Allflame', '2026-08-27T12:00:00.000Z');
    const settings = { ...DEFAULT_SETTINGS, leagueName: 'Allflame', atlasTreeUrl: url, ...patch };
    expect(hasCurrentAtlasStatsRead(settings)).toBe(true);
    expect(hasCurrentAtlasStatsRead({ ...settings, atlasTreeUrl: `${url}x` })).toBe(false);
    expect(hasCurrentAtlasStatsRead({ ...settings, leagueName: 'Mirage' })).toBe(false);
  });

  it('reads a transit choice from a full allocation and retains the answered effect for this tree', () => {
    const url = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAABgAAAwIAYfNxdXF1AAA=';
    const code = btoa(String.fromCharCode(0, 0, 0, 6, 0, 0, 2, 0x61, 0xf3, 0x90, 0x06, 0, 0));
    const ids = readAllocatedNodeIds({ code, points: 2 });
    expect(ids).toEqual([25075, 36870]);
    expect(readAllocatedNodeIds({ code, points: 1 })).toBeUndefined();
    expect(readAllocatedNodeIds({ code: code.slice(0, -4), points: 2 })).toBeUndefined();
    expect(allocatedChoiceNodes(url)).toEqual([]);
    const patch = buildAtlasStatsSyncPatch([], url, 'Covens', undefined, ids);
    expect(patch.atlasStatsRead?.choiceNodeIds).toEqual([36870]);
    const [choice] = allocatedChoiceNodes(url, patch.atlasStatsRead?.choiceNodeIds);
    expect(choice.name).toBe('Controlled Detonation');
    const settings = { ...DEFAULT_SETTINGS, ...patch, leagueName: 'Covens', atlasTreeUrl: url,
      atlasChoiceAnswers: { sourceUrl: url, leagueName: 'Covens', effects: { '36870': choice.options[1].id } } };
    expect(currentChoiceEffects(settings)).toEqual(['Expedition Detonation Chains in your Maps travel 50% faster']);
    expect(currentChoiceEffects({ ...settings, leagueName: 'Allflame' })).toEqual([]);
  });

  it('rejects a stock or incomplete source URL', () => {
    expect(() => buildAtlasStatsSyncPatch([], 'https://pathofpathing.com', 'Allflame'))
      .toThrow('complete Atlas planner tree URL');
  });
});

describe('Covens tree-panel sync after reopening a session', () => {
  const origin = 'https://atlas.wraeclastledger.com/';
  function link(nodes: number[], choices: string) {
    const word = (id: number) => [id >> 8, id & 255];
    const bytes = [0, 0, 0, 6, 0, 0, nodes.length + 1, nodes.length, 0,
      ...nodes.flatMap(word), ...word(29045), 0, 0];
    return origin + '?v=3.30.0-atlas&choices=' + choices + '#' +
      btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
  }
  const original = link([712, 19729, 30266], '712-8618.19729-5397');
  const equivalent = link([30266, 712, 19729], '19729-5397.712-8618').replace(/=+$/, '');
  const changed = link([712, 19729], '712-8618.19729-5397');
  const otherChoice = link([712, 19729, 30266], '712-17864.19729-5397');

  it('retains bonuses, booked costs and choices across an equivalent planner link', () => {
    const initial = useSessionStore.getState();
    try {
      useSessionStore.setState({settings: { ...DEFAULT_SETTINGS, divinePrice: 150, leagueName: 'Covens', atlasTreeUrl: original,
        threadSlots: ['Abyss Thread', 'Breach Thread', 'Blight Thread'].map(name => ({ name, count: 1, price: 5 })) }});
      const patch = buildAtlasStatsSyncPatch([{ title: 'Map Device', stats: [
        '5% increased effect of Explicit Modifiers on your Maps per different Thread used with Map',
        'Map Device has 20% chance not to consume Threads',
        '2% increased effect of Explicit Modifiers on your Maps per Explicit Modifier',
        '22% increased effect of Explicit Modifiers on your Maps',
      ] }], original, 'Covens', undefined, [712,19729,30266], original, { '712':'8618', '19729':'5397' });
      applyAtlasStatsSyncPatch(initial.updateSetting, patch);
      const stored = encodeSessionPayload(useSessionStore.getState());
      const reopened = decodeSessionPayload(JSON.parse(JSON.stringify(stored)), DEFAULT_SETTINGS).settings;
      const settings = { ...reopened, atlasTreeUrl: equivalent };
      expect(hasCurrentAtlasStatsRead(settings)).toBe(true);
      expect(currentChoiceEffects(settings)).toEqual(currentChoiceEffects(reopened));
      expect(currentChoiceEffects(settings).length).toBeGreaterThan(0);
      const observed = [{ explicitModCount: 6, isUnidentified: false }];
      expect(computeMultiplier(settings, observed)).toMatchObject({ threadEffect: 15, multiplier: 1.49 });
      const costs = computeCosts(settings, 2);
      expect(costs).toEqual(computeCosts(reopened, 2));
      expect(costs.threadsAfterSavingsChaos).toBe(24);
      const map = parseMapClipboard('Item Class: Maps\nRarity: Normal\nFixture\nNightmare Map\n--------\nAtlas Drops: +0%\n--------\nTravel to a Map of this tier or lower by using this in a personal Map Device.')!;
      const maps = Array.from({length: 144}, () => ({...map, explicitModCount: 0}));
      const sample = maps.slice(0, 2);
      const fields = buildCovensShare(settings, sample)!;
      const raw = buildDiscordExport({ maps: sample, settings, lootItems: [], baselineTotal: 0,
        investmentNeutralization: 0, gameDataRevision: 7, gameDataPatchVersion: '3.30' });
      const core = buildDiscordSharePayload(parseDiscordExport(raw)!, fields, costs);
      expect(decodeDiscordSharePayload(core)?.bookedCosts).toEqual({
        bookedItemCosts: costs.bookedItemCosts, mapAndRollingChaos: costs.mapAndRollingChaos, threadsAfterSavingsChaos: 24, totalInvest: costs.totalInvest,
      });
      expect(covensProjectionTiles(settings,maps).setupWarning).toBeUndefined();
      for (const url of [changed,otherChoice]) {
        const different = { ...settings,atlasTreeUrl:url };
        expect(hasCurrentAtlasStatsRead(different)).toBe(false);
        expect(computeCosts(different,2).threadsAfterSavingsChaos).toBe(30);
        const result = covensProjectionTiles(different,maps);
        expect(result.setupWarning).toEqual({title:'Atlas Tree changed',
          detail:'A different tree URL was detected. Sync again to refresh the derived setup.'});
        expect(result.issues).toEqual([]);
        expect(result.report).toBe('');
        expect(result.tiles.atlasDrops?.proj).toBeUndefined();
      }
    } finally { useSessionStore.setState(initial); }
  });

  it('distinguishes version, planner options, ambiguous choices and truncated codes', () => {
    expect(sameAtlasTree(original,equivalent)).toBe(true);
    for (const url of [equivalent.replace('3.30.', '3.29.'), equivalent.replace('?v=', '?c=2&v='),
      equivalent.replace('712-8618', '712-8618.712-17864'), equivalent.slice(0,-3)]) {
      expect(sameAtlasTree(original,url)).toBe(false);
    }
  });
});
