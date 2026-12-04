import { describe, expect, it } from 'vitest';
import {
  allocatedMechanicCounts,
  deriveAtlasDetectedTags,
  MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG,
} from './atlasTags';

describe('allocatedMechanicCounts', () => {
  const encounter = [{ title: 'Breach', stats: ['Breaches in your Maps spawn 5% increased Magic Monsters'] }];

  it.each([
    ['3.30.0-atlas', 55213, 'Torment', 'torment'],
    ['3.29.0-atlas', 13943, 'Mercenaries', 'trarthus'],
    ['3.29.0-atlas', 42643, 'Mercenaries', 'trarthus'],
  ] as const)('counts corrected %s passive %i in its mechanic', (version, id, heading, tag) => {
    const groups = [{ title: heading, stats: ['10% increased Rewards'] }];
    expect(allocatedMechanicCounts(version, [id], groups)).toEqual({ [tag]: 1 });
  });

  it('uses the node catalogue for the exact version and distinguishes unknown from empty', () => {
    expect(allocatedMechanicCounts('3.29.0-atlas', [448], encounter)).toEqual({ breach: 1 });
    expect(allocatedMechanicCounts('3.30.0-atlas', [448], encounter)).toEqual({});
    expect(allocatedMechanicCounts('3.30.0-atlas', [], encounter)).toEqual({});
    expect(allocatedMechanicCounts('3.30.0-atlas', undefined, encounter)).toBeUndefined();
    expect(allocatedMechanicCounts('3.28.0-atlas', [448], encounter)).toBeUndefined();
  });

  it('does not count incidental travel evidence', () => {
    expect(allocatedMechanicCounts('3.30.0-atlas', [469], [{
      title: 'Breach', stats: ['Your Maps have +5% chance to contain Breaches'],
    }])).toEqual({});
  });
});

describe('deriveAtlasDetectedTags', () => {
  it('excludes mechanics disabled by Atlas block nodes', () => {
    expect(deriveAtlasDetectedTags([
      {
        title: 'Legion',
        stats: ['Your Maps have no chance to contain Legion Encounters'],
      },
      {
        title: 'Expedition',
        stats: ['Your Maps have no chance to contain Expedition Encounters'],
      },
      {
        title: 'Heist',
        stats: ["Your Maps have +90% chance to contain a Smuggler's Cache"],
      },
    ])).toEqual(['heist']);
  });

  it('uses the stock Atlas headings for Ambush and Divination', () => {
    expect(deriveAtlasDetectedTags([{ title: 'Strongboxes', stats: ['Strongboxes in your Maps are Corrupted'] },
      { title: 'Divination Cards', stats: ['Divination Cards found in your Maps are from two random other Maps'] }]))
      .toEqual(['ambush', 'divination']);
  });

  it('deduplicates recognized positive headings and ignores unknown groups', () => {
    expect(deriveAtlasDetectedTags([
      { title: 'The Searing Exarch', stats: ['Maps have increased influence'] },
      { title: 'searing exarch', stats: ['Maps have another positive stat'] },
      { title: 'Atlas Memories', stats: ['Maps have Memory Influence'] },
      { title: 'The Eater of Worlds', stats: ['Eldritch Altars Influenced by The Eater of Worlds have an additional Downside'] },
    ])).toEqual(['exarch', 'eater']);
  });

  it('returns an empty array so callers can clear stale tree tags', () => {
    expect(deriveAtlasDetectedTags([
      { title: 'Legion', stats: ['YOUR MAPS HAVE NO CHANCE TO CONTAIN LEGION ENCOUNTERS'] },
    ])).toEqual([]);
  });

  it('recognizes current-league headings and maps Mercenaries to Trarthus', () => {
    expect(deriveAtlasDetectedTags([
      { title: 'Bestiary', stats: ['Your Maps have +100% chance to contain Einhar'] },
      { title: 'Mercenaries', stats: ['Your Maps contain an additional Mercenary'] },
      { title: 'Settlers of Kalguur', stats: ['Your Maps have +102% chance to contain Ore Deposits'] },
    ])).toEqual(['bestiary', 'trarthus', 'kalguur']);
  });

  it('maps the Rogue Exiles Atlas heading to the Anarchy strategy tag', () => {
    expect(deriveAtlasDetectedTags([
      {
        title: 'Rogue Exiles',
        stats: [
          'Your Maps have a 100% chance to contain an additional Rogue Exile',
          'Your Maps have a 8% chance to contain 20 additional Rogue Exiles',
          '30% chance for Wild Rogue Exiles in your Maps to appear in Pairs',
          'Rogue Exiles in your Maps have 35% chance to drop an additional Currency Item',
          'Map Bosses have 20% chance to be accompanied by two Rogue Exile Bodyguards',
          'Wild Rogue Exiles in your Maps are Possessed by a Tormented Spirit',
          'Wild Rogue Exiles in your Maps have 50% chance to have additional Rewards',
          'Rogue Exiles in your Maps have 100% more Life',
          'Your Maps are inhabited by an additional Rogue Exile',
        ],
      },
    ])).toEqual(['anarchy']);
  });

  it('does not infer Bestiary from a disabled Atlas group', () => {
    expect(deriveAtlasDetectedTags([
      { title: 'Bestiary', stats: ['Your Maps have no chance to contain Einhar'] },
    ])).toEqual([]);
  });

  it('does not infer Kalguur from a disabled Atlas group', () => {
    expect(deriveAtlasDetectedTags([
      { title: 'Settlers of Kalguur', stats: ['Your Maps have no chance to contain Ore Deposits'] },
    ])).toEqual([]);
  });

  it('discards low encounter-chance-only pathing but retains meaningful investment', () => {
    expect(deriveAtlasDetectedTags([
      {
        title: 'Betrayal',
        stats: [
          'Your Maps have +8% chance to contain Jun',
          'Scarabs dropped in your Maps have 8% increased chance to be Betrayal Scarabs',
        ],
      },
      {
        title: 'Legion',
        stats: [
          `Your Maps have +${MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG - 1}% chance to contain a Legion Encounter`,
          `Scarabs dropped in your Maps have ${MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG - 1}% increased chance to be Legion Scarabs`,
        ],
      },
      {
        title: 'Harvest',
        stats: [
          'Your Maps have +8% chance to contain The Sacred Grove',
          'Scarabs dropped in your Maps have 8% increased chance to be Harvest Scarabs',
          'Harvest Crops in your Maps have 10% increased chance to contain a Tier 4 Plant',
        ],
      },
      {
        title: 'Heist',
        stats: [
          `Your Maps have +${MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG}% chance to contain a Smuggler's Cache`,
          `Scarabs dropped in your Maps have ${MIN_ATLAS_ENCOUNTER_CHANCE_FOR_TAG}% increased chance to be Heist Scarabs`,
        ],
      },
    ])).toEqual(['harvest', 'heist']);
  });
});

it('ignores Thread weighting alone and recognizes substantive mechanic investment beside it', () => {
  const weight = '200% increased chance for [Thread|Threads] in your Maps to be of type';
  expect(deriveAtlasDetectedTags([{ title: 'Expedition', stats: [weight] }])).toEqual([]);
  expect(deriveAtlasDetectedTags([{ title: 'Expedition', stats: [weight, 'Expedition Monsters in your Maps grant increased Experience'] }])).toEqual(['expedition']);
});
