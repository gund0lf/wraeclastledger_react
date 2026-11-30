import { COVENS_AFFIXES, presetAffixes } from '../../../shared/gameData/nightmareBuilderRewards';
import { PRESET_GROUPS } from './regexBuilderPresets';
import { generatePosRegex, REGEX_CHAR_LIMIT } from './regexBuilder';

// Exact reward-tier searches have a narrower meaning than the legacy mechanic tokens.
const overrides: Readonly<Record<string, string | null>> = {
  rch: 'xar', volati: 'volat', defenc: 'less def', maxres: '-20% to all', expres: '-20% to all',
  bufscar: 'yers expire 100', shield: '[78]\\d% of max', oppress: '100% chance to su',
  protect: '50% monster ph', fph: 'g 2', life: '[09]\\d% m', mondam: '^[34].* d',
  poss: null, speed: null, aoe: null, curses: null, tunn: null,
};

const presets = PRESET_GROUPS.flatMap(group => group.mods);
export const rareMapChoices = COVENS_AFFIXES.flatMap(affix => {
  const preset = presets.find(mod => presetAffixes[mod.id] === affix.id);
  if (!preset) return [];
  const token = overrides[preset.id] === undefined ? preset.token : overrides[preset.id];
  return [{ affix, token }];
});

const fits = (query: string) => query.length > 0 && query.length <= REGEX_CHAR_LIMIT;
const contains = (mask: number, subset: number) => (mask & subset) === subset;
const bitsOf = (mask: number, bits: number[]) => bits.filter(bit => mask & bit);

function maximal(masks: number[]) {
  const distinct = [...new Set(masks)];
  return distinct.filter(mask => !distinct.some(other => mask !== other && contains(other, mask)));
}

// A triple has a majority in exactly one half. To miss this half's search,
// an item can have at most one member of the half, or only two from the half.
function majorityMisses(half: number, all: number, bits: number[]) {
  const own = bitsOf(half, bits);
  return [...own.map(bit => (all ^ half) | bit),
    ...own.flatMap((bit, i) => own.slice(i + 1).map(other => bit | other))];
}

function splitKeepers(tokens: string[]): string[] {
  // Bound the partition search on the UI thread. Each half must independently fit.
  if (tokens.length > 9) return [];
  const bits = tokens.map((_, i) => 1 << i);
  const all = (1 << tokens.length) - 1;
  const clauses = Array.from({ length: all + 1 }, (_, missed) =>
    '"' + tokens.filter((_, i) => !(missed & bits[i])).join('|') + '"');
  const render = (misses: number[]) => misses.map(mask => clauses[mask]).join(' ');
  const triples = clauses.map((_, i) => i).filter(mask => bitsOf(mask, bits).length === 3);
  const halfSize = Math.floor(tokens.length / 2);
  // Start with the shortest alternatives together. Resolve equal lengths by preset order.
  const weight = (mask: number) => tokens.reduce((sum, t, i) => sum + ((mask & bits[i]) ? t.length : 0), 0);
  const halves = clauses.map((_, i) => i).filter(mask => bitsOf(mask, bits).length === halfSize)
    .sort((a, b) => weight(a) - weight(b));
  for (const half of halves) {
    const small = majorityMisses(half, all, bits);
    const large = majorityMisses(all ^ half, all, bits);
    const direct = [render(large), render(small)];
    if (direct.every(fits)) return direct;
    for (const triple of triples) {
      if (bitsOf(half & triple, bits).length >= 2) continue;
      // Move one triple from the large family to the small one. For the large
      // family the triple itself becomes a maximal miss. For the small family
      // each old miss containing it must now omit one of its three members.
      const a = render(maximal([...large, triple]));
      if (!fits(a)) continue;
      const b = render(maximal(small.flatMap(mask => contains(mask, triple)
        ? bitsOf(triple, bits).map(bit => mask ^ bit) : [mask])));
      if (fits(b)) return [a, b];
    }
  }
  return [];
}

export function rareMapSearches(side: string, selected: readonly string[]) {
  const choices = rareMapChoices.filter(row => row.affix.side === side && selected.includes(row.affix.id));
  // Use stable stock order so click order never changes the split.
  const tokens = presets.flatMap(preset => {
    const row = choices.find(choice => choice.affix.id === presetAffixes[preset.id]);
    return row?.token ? [row.token] : [];
  });
  const unique = [...new Set(tokens)];
  const rolling = generatePosRegex(unique, 2);
  const keeper = generatePosRegex(unique, 3);
  return {
    count: unique.length,
    rolling: fits(rolling) ? rolling : '',
    keepers: fits(keeper) ? [keeper] : keeper ? splitKeepers(unique) : [],
  };
}
