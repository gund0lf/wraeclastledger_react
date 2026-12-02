import { describe, expect, it } from 'vitest';
import {
  SESSION_PAYLOAD_KEYS,
  SESSION_PAYLOAD_PORTABLE_KEY_BY_PAYLOAD_KEY,
  createSessionPayload,
  hasExactSessionPayloadKeys,
  portableFieldsFromSessionPayload,
  sessionPayloadFromPortableFields,
} from '../../../shared/sessionPayload';
import { DEFAULT_SETTINGS } from '../store/useSessionStore';
import { parseSessionRepositoryRequest } from '../../../shared/sessionRepositoryIpc';
import type { ManualLootItem } from '../types';
import {
  decodeSessionPayload,
  encodeSessionPayload,
  SESSION_PAYLOAD_STATE_KEY_BY_PAYLOAD_KEY,
} from '../repository/sessionPayloadCodec';

describe('WP14 session payload codec', () => {
  it('saves imported and matched CSV metadata through the repository while keeping locations in the open session', () => {
    const csvSources = {
      baseline: { name: 'before.csv', path: '/selected/before.csv', importedAt: '2026-01-01T10:00:00Z' },
      current: { name: 'after.csv', path: null, importedAt: null },
    };
    const payload = encodeSessionPayload({
      csvSources, maps: [], lootItems: [], baselineItems: [], baselineTotal: 0, manualLootItems: [],
      manualStatistics: {}, manualRunTimer: { accumulatedMs: 0, runningSince: null, lastHeartbeatAt: null, finishedAt: null },
      settings: DEFAULT_SETTINGS, sessionNotes: '', investmentNeutralization: 0, investmentDismissed: false, loadedStrategyInfo: null,
    });
    const request = { operation: 'save', target: { kind: 'working' }, expectedGeneration: 1, payload };
    expect(parseSessionRepositoryRequest(request)).toEqual(request);
    expect(decodeSessionPayload(payload, DEFAULT_SETTINGS).csvSources).toEqual({
      baseline: { ...csvSources.baseline, path: null }, current: csvSources.current,
    });
    expect(payload.csvSources).toEqual({
      baseline: { name: 'before.csv', importedAt: csvSources.baseline.importedAt },
      current: { name: 'after.csv', importedAt: null },
    });
    expect(csvSources.baseline.path).toBe('/selected/before.csv');
  });

  it('retains absent, zero and positive strands plus legacy influence across save/load and portable JSON', () => {
    const manualLootItems: ManualLootItem[] = [undefined, 0, 40, 100].map((memoryStrands, index) => ({
      id: `quality-${index}`, name: 'Kinetic Wand', quantity: 1, total: 120, category: 'Other', note: '',
      identity: {
        kind: 'quality-base', equipmentGroup: 'weapon', base: 'Kinetic Wand', quality: 27,
        influence: 'Elder', ...(memoryStrands !== undefined ? { memoryStrands } : {}),
      },
    }));
    const encoded = encodeSessionPayload({
      maps: [], lootItems: [], baselineItems: [], baselineTotal: 0, manualLootItems,
      manualStatistics: {},
      manualRunTimer: { accumulatedMs: 0, runningSince: null, lastHeartbeatAt: null, finishedAt: null },
      settings: DEFAULT_SETTINGS, sessionNotes: '',
      investmentNeutralization: 0, investmentDismissed: false, loadedStrategyInfo: null,
    });
    const portable = JSON.parse(JSON.stringify(portableFieldsFromSessionPayload(encoded)));
    const restored = decodeSessionPayload(sessionPayloadFromPortableFields(portable), DEFAULT_SETTINGS);
    expect(restored.manualLootItems).toEqual(manualLootItems);
  });

  it('recovers an exact zero for a retained Normal-map clipboard without guessing stripped legacy maps', () => {
    const normalRawText = [
      'Item Class: Maps',
      'Rarity: Normal',
      'Map (Tier 16)',
      '--------',
      'Item Level: 85',
      '--------',
      'Monster Level: 83',
      '--------',
      'Travel to a Map of this tier or lower by using this in a personal Map Device. Maps can only be used once.',
    ].join('\n');
    const payload = createSessionPayload({
      maps: [
        { id: 'normal', rawText: normalRawText },
        { id: 'stripped-legacy' },
      ],
      lootItems: [],
      baselineItems: [],
      baselineTotal: 0,
      manualLootItems: [],
      manualStatistics: {},
      manualRunTimer: {},
      settings: {},
      sessionNotes: '',
      investmentNeutralization: 0,
      investmentDismissed: false,
      strategySourceContext: null,
    });

    const decoded = decodeSessionPayload(payload, DEFAULT_SETTINGS);
    expect(decoded.maps[0].explicitModCount).toBe(0);
    expect(decoded.maps[1].explicitModCount).toBeUndefined();
  });

  it('encodes and decodes every session-owned runtime field through one exact contract', () => {
    const encoded = encodeSessionPayload({
      maps: [],
      lootItems: [],
      baselineItems: [],
      baselineTotal: 17,
      manualLootItems: [{
        id: 'manual-chart',
        name: 'Chart (Abyssal Plain)',
        quantity: 1,
        total: 120,
        category: 'League',
        note: '',
        identity: { kind: 'chart', chart: 'Chart (Abyssal Plain)' },
      }],
      manualStatistics: {
        wildwoodEncounters: 3,
        setupProvenance: {
          wildwood: {
            contexts: [{
              schemaVersion: 1,
              modelRevision: 'allflame-v1',
              captureSource: 'manual-entry',
              leagueName: 'Allflame',
              atlasSource: 'unavailable',
              atlasTreeUrl: null,
              atlasDetectedTags: [],
              scarabNames: ['Scarab of Wisps'],
            }],
          },
        },
      },
      manualRunTimer: { accumulatedMs: 90_000, runningSince: null, lastHeartbeatAt: null, finishedAt: null },
      settings: { ...DEFAULT_SETTINGS, divinePrice: 211 },
      sessionNotes: 'codec note',
      investmentNeutralization: 29,
      investmentDismissed: true,
      loadedStrategyInfo: null,
    });

    expect(hasExactSessionPayloadKeys(encoded)).toBe(true);
    expect(Object.keys(encoded).sort()).toEqual([...SESSION_PAYLOAD_KEYS].sort());
    expect(Object.keys(SESSION_PAYLOAD_STATE_KEY_BY_PAYLOAD_KEY).sort())
      .toEqual([...SESSION_PAYLOAD_KEYS].sort());
    expect(Object.keys(SESSION_PAYLOAD_PORTABLE_KEY_BY_PAYLOAD_KEY).sort())
      .toEqual(SESSION_PAYLOAD_KEYS.filter(key => key !== 'csvSources').sort());
    expect(new Set(Object.values(SESSION_PAYLOAD_STATE_KEY_BY_PAYLOAD_KEY)).size)
      .toBe(SESSION_PAYLOAD_KEYS.length);
    expect(new Set(Object.values(SESSION_PAYLOAD_PORTABLE_KEY_BY_PAYLOAD_KEY)).size)
      .toBe(SESSION_PAYLOAD_KEYS.length - 1);
    expect(decodeSessionPayload(encoded, DEFAULT_SETTINGS)).toMatchObject({
      baselineTotal: 17,
      manualLootItems: [{
        id: 'manual-chart',
        identity: { kind: 'chart', chart: 'Chart (Abyssal Plain)' },
      }],
      manualStatistics: {
        wildwoodEncounters: 3,
        setupProvenance: {
          wildwood: {
            contexts: [{
              schemaVersion: 1,
              modelRevision: 'allflame-v1',
              captureSource: 'manual-entry',
              leagueName: 'Allflame',
              atlasSource: 'unavailable',
              atlasTreeUrl: null,
              atlasDetectedTags: [],
              scarabNames: ['Scarab of Wisps'],
            }],
          },
        },
      },
      manualRunTimer: { accumulatedMs: 90_000, runningSince: null, lastHeartbeatAt: null, finishedAt: null },
      settings: { divinePrice: 211 },
      sessionNotes: 'codec note',
      investmentNeutralization: 29,
      investmentDismissed: true,
      loadedStrategyInfo: null,
    });
  });

  it('round-trips every payload field through the portable import/export names', () => {
    const payload = createSessionPayload({
      maps: [{ marker: 'maps' }],
      lootItems: [{ marker: 'loot' }],
      baselineItems: [{ marker: 'baseline' }],
      baselineTotal: 101,
      manualLootItems: [{ marker: 'manual-loot' }],
      manualStatistics: { marker: 'manual-statistics' },
      manualRunTimer: { accumulatedMs: 123, runningSince: null, lastHeartbeatAt: null, finishedAt: null },
      settings: { marker: 'settings' },
      sessionNotes: 'portable note',
      investmentNeutralization: 202,
      investmentDismissed: true,
      strategySourceContext: { marker: 'strategy-source' },
    });

    const sources = { baseline: { name: 'before.csv', path: '/local/before.csv', importedAt: null } };
    const portable = portableFieldsFromSessionPayload({ ...payload, csvSources: sources });
    expect(JSON.stringify(portable)).not.toContain('before.csv');
    expect(sessionPayloadFromPortableFields(portable)).toEqual({ ...payload, csvSources: {} });
  });
});
