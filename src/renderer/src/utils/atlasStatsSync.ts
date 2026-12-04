import {
  deriveAtlasCalcSettingsSnapshot,
  deriveBestiaryAtlasSetup,
  deriveMercenaryAtlasSetup,
  type AtlasStatGroup,
  type AtlasStatsReadResult,
} from '../../../shared/atlasStats';
import type { SessionSettings } from '../types';
import { BUNDLED_MANIFEST } from '../../../shared/gameData/manifest';
import { getManifest } from './gameData';
import { allocatedChoiceNodes } from './atlasChoices';
import { allocatedMechanicCounts, deriveAtlasDetectedTags } from './atlasTags';
import { isPathofpathingTreeUrl, sameAtlasTree } from './atlasUrl';
import type { SessionMutationOrigin } from './sessionMutationOrigin';

export type AtlasStatsSyncPatch = Pick<
  SessionSettings,
  | 'smallNodesAllocated'
  | 'mountingModifiers'
  | 'multiplyingModifiersAllocated'
  | 'atlasDetectedTags'
  | 'bestiaryAtlasSetup'
  | 'mercenaryAtlasSetup'
  | 'atlasChoiceAnswers'
  | 'atlasStatsRead'
>;

export type UpdateSessionSetting = <K extends keyof SessionSettings>(
  key: K,
  value: SessionSettings[K],
  origin?: SessionMutationOrigin,
) => void;

export function incompatibleAtlasVersion(sourceUrl: string, league: string): string | undefined {
  const required = getManifest().leagueRules?.[league]?.atlasTreeVersion
    ?? BUNDLED_MANIFEST.leagueRules?.[league]?.atlasTreeVersion;
  if (required && new URL(sourceUrl).searchParams.get('v') !== required) return required;
  return undefined;
}

function assertSyncSource(sourceUrl: string, leagueName: string): void {
  if (!isPathofpathingTreeUrl(sourceUrl)) {
    throw new Error('A complete Atlas planner tree URL is required for setup sync');
  }
  const required = incompatibleAtlasVersion(sourceUrl, leagueName);
  if (required) throw new Error(`Open a ${required} tree to sync Atlas bonuses for ${leagueName}.`);
}

export async function readAtlasStatsForLeague(sourceUrl: string, leagueName: string): Promise<AtlasStatsReadResult> {
  assertSyncSource(sourceUrl, leagueName);
  return window.api.readAtlasTreeStats(sourceUrl);
}

type SyncSettings = Partial<Pick<SessionSettings, 'atlasStatsRead' | 'atlasTreeUrl' | 'leagueName'>>;

export function atlasSyncProblem(settings: SyncSettings) {
  const read = settings.atlasStatsRead;
  if (!read) return { title: 'Sync Atlas setup', detail: 'No Atlas setup has been synced for this session. Sync to read its allocated modifiers.' };
  if (read.schemaVersion !== 1 || typeof read.sourceUrl !== 'string' || !isPathofpathingTreeUrl(read.sourceUrl)
    || typeof read.readAt !== 'string' || !read.calc || !Number.isFinite(read.calc.smallNodesAllocated)
    || typeof read.calc.mountingModifiers !== 'boolean' || typeof read.calc.multiplyingModifiersAllocated !== 'boolean') {
    return { title: 'Verify Atlas setup', detail: 'The saved Atlas read is incomplete. Sync again to refresh the derived setup.' };
  }
  if (read.leagueName !== settings.leagueName) return { title: 'Verify Atlas setup',
    detail: `These Atlas bonuses were last synced for ${read.leagueName}. Sync your ${settings.leagueName} tree to update them.` };
  const version = incompatibleAtlasVersion(read.sourceUrl, settings.leagueName ?? '');
  if (version) return { title: 'Verify Atlas setup', detail: `Open a ${version} tree to sync Atlas bonuses for ${settings.leagueName}.` };
  if (!sameAtlasTree(read.sourceUrl, settings.atlasTreeUrl)) return { title: 'Atlas Tree changed',
    detail: 'A different tree URL was detected. Sync again to refresh the derived setup.' };
  return null;
}

export function hasCurrentAtlasStatsRead(settings: SyncSettings): boolean {
  return atlasSyncProblem(settings) === null;
}

/** Build every Atlas-derived session value from one successful read so Calc,
 * Run Statistics, and freshness identity can never drift across call sites. */
export function buildAtlasStatsSyncPatch(
  groups: AtlasStatGroup[],
  sourceUrl: string,
  leagueName: string,
  readAt = new Date().toISOString(),
  allocatedNodeIds?: number[],
  authoredUrl = sourceUrl,
  choiceEffects?: Record<string, string>,
  savedAnswers?: SessionSettings['atlasChoiceAnswers'],
): AtlasStatsSyncPatch {
  assertSyncSource(sourceUrl, leagueName);
  if (authoredUrl !== sourceUrl && isPathofpathingTreeUrl(authoredUrl)) assertSyncSource(authoredUrl, leagueName);
  if (choiceEffects && savedAnswers && sameAtlasTree(savedAnswers.sourceUrl, sourceUrl) && savedAnswers.leagueName === leagueName
    && Object.entries(savedAnswers.effects).some(([node, effect]) => effect && choiceEffects[node] !== effect)) {
    throw new Error('The saved Atlas choices differ from the planner link. Choose Sync setup on the Atlas tree to use its choices.');
  }
  const calc = deriveAtlasCalcSettingsSnapshot(groups);
  const counts = allocatedMechanicCounts(new URL(sourceUrl).searchParams.get('v') ?? '', allocatedNodeIds, groups);
  return {
    ...calc,
    ...(choiceEffects && { atlasChoiceAnswers: { sourceUrl, leagueName, effects: choiceEffects } }),
    atlasDetectedTags: deriveAtlasDetectedTags(groups),
    bestiaryAtlasSetup: deriveBestiaryAtlasSetup(groups),
    mercenaryAtlasSetup: deriveMercenaryAtlasSetup(groups),
    atlasStatsRead: {
      schemaVersion: 1,
      sourceUrl,
      leagueName,
      readAt,
      ...(counts && { mechanicNodeCounts: counts }),
      ...(allocatedNodeIds && { choiceNodeIds: allocatedChoiceNodes(sourceUrl, allocatedNodeIds).map(node => Number(node.id)) }),
      calc,
    },
  };
}

export function applyAtlasStatsSyncPatch(
  updateSetting: UpdateSessionSetting,
  patch: AtlasStatsSyncPatch,
  origin: SessionMutationOrigin = 'automatic',
): void {
  updateSetting('smallNodesAllocated', patch.smallNodesAllocated, origin);
  updateSetting('mountingModifiers', patch.mountingModifiers, origin);
  updateSetting('multiplyingModifiersAllocated', patch.multiplyingModifiersAllocated, origin);
  updateSetting('atlasDetectedTags', patch.atlasDetectedTags, origin);
  updateSetting('bestiaryAtlasSetup', patch.bestiaryAtlasSetup, origin);
  updateSetting('mercenaryAtlasSetup', patch.mercenaryAtlasSetup, origin);
  if (patch.atlasChoiceAnswers) updateSetting('atlasChoiceAnswers', patch.atlasChoiceAnswers, origin);
  updateSetting('atlasStatsRead', patch.atlasStatsRead, origin);
}
