import type { AtlasStatGroup } from '../../../shared/atlasStats';
import mechanicNodes from '../../../shared/gameData/atlasMechanicNodes.json';

const TITLE_TO_TAG: Record<string, string> = {
  strongboxes: 'ambush',
  'divination cards': 'divination',
  delirium: 'delirium',
  beyond: 'beyond',
  legion: 'legion',
  breach: 'breach',
  harbinger: 'harbinger',
  abyss: 'abyss',
  ritual: 'ritual',
  expedition: 'expedition',
  incursion: 'incursion',
  betrayal: 'betrayal',
  bestiary: 'bestiary',
  essence: 'essence',
  harvest: 'harvest',
  blight: 'blight',
  heist: 'heist',
  metamorph: 'metamorph',
  ultimatum: 'ultimatum',
  torment: 'torment',
  cartography: 'cartography',
  titanic: 'titanic',
  'rogue exiles': 'anarchy',
  mercenaries: 'trarthus',
  'settlers of kalguur': 'kalguur',
  'the eater of worlds': 'eater',
  'eater of worlds': 'eater',
  'the eater': 'eater',
  'the searing exarch': 'exarch',
  'searing exarch': 'exarch',
};

export const MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG = 50;

const nodesByVersion: Readonly<Record<string, Record<string, number[]>>> = mechanicNodes;
// These headings can rank an existing setup or encounter tag. They do not
// independently make it eligible for sharing.
const rankOnlyTags: Readonly<Record<string, string>> = {
  shrines: 'shrine', 'sacred flora': 'harvest', 'viridian wildwood': 'wildwood',
  sentinels: 'sentinel', mirage: 'mirage',
};

const ENCOUNTER_CHANCE_RE = /\+(\d+)% chance to (?:contain|be inhabited by)\b/i;
const SCARAB_DROP_CHANCE_RE =
  /^Scarabs dropped in your Maps have \d+% increased chance to be .+ Scarabs$/i;

/** A small travel node commonly contributes only encounter chance plus the
 * mirrored scarab-drop weighting. Treat that pair as incidental below 50%.
 * Any other mechanic-specific effect is evidence of deliberate investment,
 * while direct scarabs are handled independently by shareTags. */
function hasMeaningfulPositiveEvidence(stats: readonly string[]): boolean {
  stats = stats.map(stat => stat.replace(/\[([^\]|]+)(?:\|([^\]]+))?\]/g, (_token, name: string, label?: string) => label || name))
    .filter(stat => !/chance for Threads in your Maps to be of type|Threads found in your Maps cannot be of type|chance to drop (?:an additional )?Threads?/i.test(stat));
  if (!stats.length) return false;
  const encounterChance = stats.reduce((sum, stat) => {
    const match = stat.trim().match(ENCOUNTER_CHANCE_RE);
    return sum + (match ? Number.parseInt(match[1], 10) : 0);
  }, 0);

  if (encounterChance === 0 || encounterChance >= MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG) {
    return true;
  }

  return stats.some((stat) => {
    const normalized = stat.trim();
    return !ENCOUNTER_CHANCE_RE.test(normalized) && !SCARAB_DROP_CHANCE_RE.test(normalized);
  });
}

/** Path of Pathing keeps a mechanic heading visible for allocated block nodes.
 * The heading is not positive evidence when its stats say the mechanic cannot
 * occur. Low encounter-chance-only travel allocation is also not enough to
 * describe a strategy, so exclude both forms before deriving tags. */
function isPositiveGroup(group: AtlasStatGroup): boolean {
  return !group.stats.some(stat => /\bno chance to contain\b/i.test(stat))
    && hasMeaningfulPositiveEvidence(group.stats);
}

export function deriveAtlasDetectedTags(groups: readonly AtlasStatGroup[]): string[] {
  return Array.from(new Set(groups.flatMap((group) => {
    const tag = TITLE_TO_TAG[group.title.trim().toLowerCase()];
    return tag && isPositiveGroup(group) ? [tag] : [];
  })));
}

export function allocatedMechanicCounts(version: string, ids: readonly number[] | undefined, groups: readonly AtlasStatGroup[]) {
  const tree = nodesByVersion[version];
  if (!tree || !ids) return undefined;
  const allocated = new Set(ids);
  const counts: Record<string, number> = {};
  const positive = new Set(groups.filter(isPositiveGroup).map(group => group.title.trim().toLowerCase()));
  for (const [heading, members] of Object.entries(tree)) {
    const key = heading.toLowerCase();
    const tag = TITLE_TO_TAG[key] ?? rankOnlyTags[key];
    if (!tag || !positive.has(key)) continue;
    const count = members.filter(id => allocated.has(id)).length;
    if (count) counts[tag] = (counts[tag] ?? 0) + count;
  }
  return counts;
}
