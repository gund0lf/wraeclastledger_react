import type { SessionSettings } from '../types';
import { getManifest } from './gameData';
import { isPathofpathingTreeUrl, plannerAllocation, sameAtlasTree } from './atlasUrl';

type ChoiceContext = Partial<Pick<SessionSettings, 'atlasTreeUrl' | 'leagueName' | 'atlasChoiceAnswers' | 'atlasStatsRead'>>;

export function allocatedChoiceNodes(sourceUrl: string, allocatedIds?: readonly number[]) {
  if (!isPathofpathingTreeUrl(sourceUrl)) return [];
  const url = new URL(sourceUrl);
  const choices = getManifest().atlasTrees?.[url.searchParams.get('v') ?? '']?.choices;
  if (!choices) return [];
  if (Array.isArray(allocatedIds)) return [...new Set<number>(allocatedIds)].flatMap(id =>
    Number.isInteger(id) && Object.prototype.hasOwnProperty.call(choices, id) ? [{ id: String(id), ...choices[id] }] : []);
  const ids = plannerAllocation(url.hash)?.desired ?? [];
  return [...new Set(ids)].flatMap(id => choices[id] ? [{ id: String(id), ...choices[id] }] : []);
}

export function currentChoiceSelections(settings: ChoiceContext) {
  const answers = settings.atlasChoiceAnswers;
  if (!answers || !settings.atlasTreeUrl || !sameAtlasTree(answers.sourceUrl, settings.atlasTreeUrl)
    || answers.leagueName !== settings.leagueName || !settings.atlasStatsRead || !sameAtlasTree(settings.atlasStatsRead.sourceUrl, answers.sourceUrl)
    || settings.atlasStatsRead.leagueName !== answers.leagueName) return [];
  return allocatedChoiceNodes(answers.sourceUrl, settings.atlasStatsRead?.choiceNodeIds).flatMap(node =>
    node.options.filter(option => option.id === answers.effects?.[node.id]).map(option => ({ nodeId: node.id, option })));
}

export function currentChoiceEffects(settings: ChoiceContext) {
  return currentChoiceSelections(settings).map(({ option }) => option.text);
}
