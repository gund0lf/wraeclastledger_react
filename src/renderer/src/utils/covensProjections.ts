import { readCopiedEnchant, unknownEnchantReport } from './mapParser';
import { COVENS_AFFIXES, type CovensAffix } from '../../../shared/gameData/nightmareBuilderRewards';
import { version } from '../../../../package.json';
import { getManifest } from './gameData';
import type { MapData, SessionSettings } from '../types';
import { chiselForLeague, QUALITY_STAT_EFFECTS } from './constants';
import { computeMultiplier } from './profit';
import { atlasSyncProblem } from './atlasStatsSync';
import { copiedReward, isHistoricalRewardMap } from './covensObservations';
import { currentChoiceEffects, allocatedChoiceNodes } from './atlasChoices';

export const covensRewardKeys = ['atlasDrops', 'rarity', 'packSize', 'moreMaps', 'moreThreads'] as const;
type Key = typeof covensRewardKeys[number];
const fields = { atlasDrops: 'atlasDrops', rarity: 'rarity', packSize: 'pack', moreMaps: 'maps', moreThreads: 'threads' } as const;
interface RewardTile { avg: number; proj?: number; count: number }
export const covensStatLabels = { atlasDrops: 'Atlas Drops', rarity: 'Rarity', packSize: 'Pack Size', moreMaps: 'More Maps', moreThreads: 'More Threads' };

function normalize(line: string) {
  return line.toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, '-')
    .replace(/\s*-\s*unscalable value$/i, '').replace(/(\d+)\(-?\d+--?\d+\)/g, '$1')
    .replace(/(?:1|a) random shrine buffs?/, 'a random shrine buff')
    .replace(/\b1 additional modifiers\b/g, '1 additional modifier').trim();
}

// Keep fixed values and validate rolled ranges, including signed resistance rolls.
function statMatcher(template: string) {
  const bounds: number[][] = [];
  const pieces = normalize(template).split(/(\(-?\d+--?\d+\))/g).map(part => {
    const range = part.match(/^\((-?\d+)-(-?\d+)\)$/);
    if (!range) return part.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    bounds.push([Number(range[1]), Number(range[2])]);
    return '(-?\\d+)';
  });
  const pattern = new RegExp('^' + pieces.join('') + '$');
  return (line: string) => {
    const match = pattern.exec(line);
    return !!match && bounds.every(([low, high], index) => Number(match[index + 1]) >= low && Number(match[index + 1]) <= high);
  };
}

const signatures = new Map<string, { affix: CovensAffix; matches: ReturnType<typeof statMatcher>[] }[]>();
for (const affix of COVENS_AFFIXES) {
  const key = affix.side + ' ' + normalize(affix.name);
  const list = signatures.get(key) ?? [];
  // Internal PoEDB stats such as "map ground effect radius [18]" never appear on the item.
  const visible = affix.stats.filter(line => !/^map [a-z\d_ %]+ \[-?\d+\]$/i.test(line));
  if (visible.length) list.push({ affix, matches: visible.map(statMatcher) });
  signatures.set(key, list);
}
function readAffixes(raw: string) {
  const groups: { side: string; name: string; lines: string[] }[] = [];
  let active: typeof groups[number] | undefined;
  for (const text of raw.replace(/<[^>]+>\{([^}]*)\}/g, '$1').split(/\r?\n/)) {
    const line = text.trim();
    if (line.startsWith('{') || /^-+$/.test(line)) {
      const header = line.match(/^\{\s*(?:Rare-only\s+)?(Prefix|Suffix) Modifier\s+"([^"]+)"/);
      active = header ? { side: header[1], name: header[2], lines: [] } : undefined;
      if (active) groups.push(active);
    } else if (line && active) active.lines.push(normalize(line));
  }
  return groups.map(group => {
    const variants = signatures.get(group.side + ' ' + normalize(group.name)) ?? [];
    const matches = variants.filter(({ matches }) => matches.every(test => group.lines.some(test)));
    // A two-line modifier can contain the whole text of the one-line version.
    const longest = Math.max(0, ...matches.map(row => row.matches.length));
    return { name: group.name, candidates: matches.filter(row => row.matches.length === longest).map(row => row.affix) };
  });
}

const floorPercent = (base: number, percent: number) => Math.floor(base * percent / 100);
function reward(row: CovensAffix, key: Key) { return row.rewards[fields[key]] ?? 0; }

function itemFlat(map: MapData, key: Key, league: string) {
  const implicit = key === 'packSize' || key === 'rarity' ? map.corruptionModifiers?.[key] ?? 0 : 0;
  const chisel = chiselForLeague(map.qualityType, league);
  if (chisel?.statKey === key) return implicit + floorPercent(map.quality, chisel.bonusAt20 * 5);
  const quality = QUALITY_STAT_EFFECTS[map.qualityType];
  if (quality?.statKey !== key) return implicit;
  const bonus = key === 'rarity' ? chiselForLeague('Procurement', league)?.bonusAt20 : undefined;
  return implicit + Math.floor(map.quality * (bonus === undefined ? quality.multiplier : bonus / 20));
}

function resolveRewardVariants(groups: CovensAffix[][], map: MapData, league: string, localPercent: number) {
  // Some top and uber rolls have identical text. Use the printed budgets to
  // eliminate impossible variants only when all explicit groups were read.
  if (groups.length !== map.explicitModCount || groups.some(group => !group.length) || !groups.some(group => group.length > 1)) return;
  for (const key of covensRewardKeys) {
    const amount = copiedReward(map, key);
    if (amount === undefined) continue;
    const shares = groups.map(group => group.map(row => floorPercent(reward(row, key), localPercent)));
    const budget = amount - itemFlat(map, key, league);
    // Only discrete sums of the other modifiers can explain the remaining budget.
    function addGroup(sums: Set<number>, values: number[]) {
      const next = new Set<number>();
      for (const sum of sums) for (const value of values) {
        if (sum + value <= budget) next.add(sum + value);
      }
      return next;
    }
    const before = [new Set([0])];
    for (const values of shares) before.push(addGroup(before[before.length - 1], values));
    if (!before[groups.length].has(budget)) continue;
    let after = new Set([0]);
    for (let index = groups.length - 1; index >= 0; index--) {
      if (groups[index].length > 1) {
        const prior = [...before[index]];
        groups[index] = groups[index].filter((_, i) =>
          prior.some(sum => after.has(budget - shares[index][i] - sum)));
      }
      after = addGroup(after, shares[index]);
    }
  }
}

export function covensProjectionTiles(settings: SessionSettings, maps: readonly MapData[]) {
  const tiles: Partial<Record<Key, RewardTile>> = {};
  const issues: string[] = [];
  const reports: string[] = [];
  const blocked = new Set<Key>();
  const problem = atlasSyncProblem(settings);
  const calc = problem ? undefined : settings.atlasStatsRead?.calc;
  const choices = currentChoiceEffects(settings);
  const rarityFromDrops = calc?.atlasDropsToRarity || choices.some(text => /atlas drops/i.test(text) && /rarity/i.test(text));
  const read = settings.atlasStatsRead;
  const missingChoice = calc && allocatedChoiceNodes(settings.atlasTreeUrl ?? '', read?.choiceNodeIds)
    .some(node => node.name === 'Malignant Modifiers' && !node.options.some(option => choices.includes(option.text)));
  const setupWarning = problem ?? (missingChoice ? { title: 'Choice missing',
    detail: 'Select the missing Malignant Modifiers choice in Atlas Calc.' } : null);
  let hasCovensMaps = false;
  for (const map of maps) {
    const enchant = readCopiedEnchant(map);
    if (enchant && !enchant.name) {
      const { issue, report } = unknownEnchantReport(map.name, enchant.lines);
      issues.push(issue);
      reports.push(report);
    }
    if (isHistoricalRewardMap(map)) continue;
    hasCovensMaps = true;
    for (const key of covensRewardKeys) {
      const base = copiedReward(map, key);
      if (base === undefined) continue;
      const tile = tiles[key] ??= { count: 0, avg: 0, proj: 0 };
      tile.count++;
      tile.avg += base;
    }
    if (setupWarning) continue;
    const affixes = readAffixes(map.rawText ?? '');
    const groups = affixes.map(group => group.candidates);
    const reasons = new Map<string, Key[]>();
    function flag(message: string, key: Key) {
      blocked.add(key);
      const keys = reasons.get(message) ?? [];
      keys.push(key);
      reasons.set(message, keys);
    }
    const localPercent = 100 + (map.corruptionModifiers?.explicitMagnitude ?? 0);
    resolveRewardVariants(groups, map, settings.leagueName, localPercent);
    const scale = computeMultiplier(settings, [map]);
    const complete = !map.isUnidentified && map.explicitModCount != null && groups.length === map.explicitModCount;
    const unrecognized = affixes.filter(group => !group.candidates.length).map(group => group.name);
    const unmatched = 'Ledger could not match ' + unrecognized.join(', ') + '. Please report this map copy.';
    const inputIssues = [
      map.isUnidentified ? 'This map is unidentified.' : !complete && 'The copy lacks full modifier details. Copy the item with its advanced details.',
      map.corruptionModifiers?.atlasPassiveEffect && 'The effect of this map’s Atlas passive modifier is unverified.',
      (map.corruptionModifiers?.randomNotables || calc?.randomNotables) && 'The random Atlas notables are unknown before entry.',
      calc?.rerollsCorruptedRare && map.isCorrupted && (!map.itemRarity || map.itemRarity === 'Rare') &&
        'Twist of Fate can reroll this map on entry.',
    ].filter((message): message is string => typeof message === 'string');
    for (const key of covensRewardKeys) {
      const base = copiedReward(map, key);
      if (base === undefined) {
        flag('The copied item has no recorded value.', key);
        continue;
      }
      const tile = tiles[key]!;
      for (const message of inputIssues) flag(message, key);
      if (inputIssues.length) continue;
      if (key === 'rarity' && (rarityFromDrops || /Atlas Drops[^\n]*(?:also apply|also affect)[^\n]*Rarity/i.test(map.rawText ?? ''))) {
        flag('The Atlas Drops interaction with Rarity is unverified.', key);
        continue;
      }
      let item = itemFlat(map, key, settings.leagueName);
      let projected = item;
      let ambiguous = false;
      for (const candidates of groups) {
        const first = candidates[0];
        if (!first) continue;
        if (!candidates.every(row => reward(row, key) === reward(first, key))) {
          flag('Several reward variants match ' + first.name + '. Please report this map copy.', key);
          ambiguous = true;
          break;
        }
        const share = floorPercent(reward(first, key), localPercent);
        const side = first.side === 'Prefix' ? scale.prefixMultiplier : scale.suffixMultiplier;
        item += share;
        projected += floorPercent(share, Math.round(side * 100));
      }
      if (ambiguous) continue;
      if (item !== base) {
        if (unrecognized.length) {
          flag(unmatched, key);
          continue;
        }
        flag('Copied ' + base + '%, but Ledger accounts for ' + item + '%. Please report this map copy.', key);
        continue;
      }
      const area = key === 'rarity' ? calc?.areaRarity ?? 0 : key === 'packSize' ? calc?.areaPackSize ?? 0 : 0;
      tile.proj = (tile.proj ?? 0) + projected + area;
    }
    const firstIssue = issues.length;
    if (unrecognized.length && !reasons.has(unmatched)) issues.push(map.name + ' — ' + unmatched);
    for (const [message, keys] of reasons) {
      issues.push(map.name + ' · ' + keys.map(key => covensStatLabels[key]).join(', ') + ' — ' + message);
    }
    if (issues.length > firstIssue) {
      // Only the item's clipboard text and its own diagnostics belong in a report.
      const parts = issues.slice(firstIssue);
      if (map.rawText?.trim()) parts.push('', map.rawText.trim());
      reports.push(parts.join('\n'));
    }
  }
  for (const key of covensRewardKeys) {
    const tile = tiles[key];
    if (!tile) continue;
    tile.avg /= tile.count;
    tile.proj = setupWarning || blocked.has(key) ? undefined : (tile.proj ?? 0) / tile.count;
  }
  const report = reports.length
    ? [`WraeclastLedger ${version} · Game data r${getManifest().revision}`, ...reports].join('\n\n')
    : '';
  return { tiles, issues, report, ...(hasCovensMaps && setupWarning && { setupWarning }) };
}
