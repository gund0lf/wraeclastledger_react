import { describe, expect, it } from 'vitest';
import { COVENS_AFFIXES } from '../../../shared/gameData/nightmareBuilderRewards';
import { rareMapChoices, rareMapSearches } from './rareMapSearch';

function rolls(line: string, annotated: boolean): string[] {
  const range = /\((-?\d+)-(-?\d+)\)/.exec(line);
  if (!range) return [line];
  const bounds = range.slice(1).map(Number);
  const suffixes = rolls(line.slice(range.index + range[0].length), annotated);
  return Array.from({ length: Math.abs(bounds[0] - bounds[1]) + 1 }, (_, i) =>
    suffixes.map(end => line.slice(0, range.index) + (Math.min(...bounds) + i) +
      (annotated ? range[0] : '') + end)).flat();
}
const evidence = COVENS_AFFIXES.map(affix => {
  const lines = affix.stats.filter(s => !/^map [a-z\d_ %]+ \[-?\d+\]$/i.test(s));
  return { affix, plain: lines.map(s => rolls(s, false)), annotated: lines.flatMap(s => rolls(s, true)) };
});

describe('rare map searches', () => {
  it('checks all selectable exact tokens against every plain roll and off-target text in both pools', () => {
    expect(rareMapChoices).toHaveLength(35);
    expect(rareMapChoices.filter(row => !row.token).map(row => row.affix.name).sort())
      .toEqual(['Enthralled', 'Fleet', 'Magnifying', 'of Curses', 'of the Juggernaut']);
    for (const { affix, token } of rareMapChoices) {
      if (!token) continue;
      const re = new RegExp(token, 'i');
      for (const row of evidence) {
        if (affix.id === row.affix.id) {
          expect(row.plain.some(line => line.every(s => re.test(s))), affix.id).toBe(true);
        } else {
          expect([...row.plain.flat(), ...row.annotated].some(s => re.test(s)),
            affix.id + ' vs ' + row.affix.id).toBe(false);
        }
      }
      for (const sample of ['Scorched', 'Malevolence', 'Defences, Armour', 'Travel to a Map',
        '25(25-30)% more Monster Life']) expect(re.test(sample), token).toBe(false);
    }
  });

  const ids = (names: string[]) => rareMapChoices.filter(row => names.includes(row.affix.name)).map(row => row.affix.id);
  const seven = ids(['Stalwart', 'Punishing', 'Fecund', 'Diluted', 'Ultimate', 'Chaining', 'Savage']);
  it('covers every subset of seven and preserves the two live keeper examples', () => {
    const result = rareMapSearches('Prefix', seven);
    expect(result.count).toBe(7);
    expect(result.rolling).toHaveLength(247);
    expect(result.keepers).toHaveLength(2);
    expect(result.keepers.every(k => k.length <= 250)).toBe(true);
    expect(rareMapSearches('Prefix', [...seven].reverse())).toEqual(result);
    const accepts = (q: string, lines: string[]) => Array.from(q.matchAll(/"([^"]+)"/g))
      .every(([, clause]) => lines.some(line => new RegExp(clause, 'i').test(line)));
    for (let mask = 0; mask < 128; mask++) {
      const selected = seven.filter((_, i) => mask & (1 << i));
      const lines = evidence.filter(row => selected.includes(row.affix.id)).flatMap(row => row.plain.map(line => line[0]));
      expect(accepts(result.rolling, lines)).toBe(selected.length >= 2);
      const hits = result.keepers.map(q => accepts(q, lines));
      expect(hits.some(Boolean)).toBe(selected.length >= 3);
      if (selected.length === 3) {
        expect(hits.filter(Boolean)).toHaveLength(1);
        if (ids(['Fecund', 'Savage', 'Punishing']).every(id => selected.includes(id))) expect(hits).toEqual([true, false]);
        if (ids(['Stalwart', 'Punishing', 'Ultimate']).every(id => selected.includes(id))) expect(hits).toEqual([false, true]);
      }
    }
  });

  it('handles empty, single-keeper, opposite-side, duplicate and oversized selections', () => {
    expect(rareMapSearches('Suffix', seven)).toEqual({ count: 0, rolling: '', keepers: [] });
    expect(rareMapSearches('Prefix', [...seven.slice(0, 3), seven[0]])).toMatchObject({ count: 3 });
    expect(rareMapSearches('Prefix', seven.slice(0, 3)).keepers).toHaveLength(1);
    expect(rareMapSearches('Suffix', rareMapChoices.map(row => row.affix.id))).toMatchObject({ rolling: '', keepers: [] });
  });
});
