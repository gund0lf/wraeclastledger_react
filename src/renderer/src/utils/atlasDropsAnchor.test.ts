import { expect, it } from 'vitest'
import { generateRunRegex, generateTradeRegex } from './priceUtils'
import { compileMagicMapPredicate } from './regexBuilder'

it('matches only the Atlas Drops header at the threshold for all three filter builders', () => {
  const run = generateRunRegex({ avgQuant: 85, avgPack: 25, avgCurr: 0, avgRarity: 0, avgScarabs: 0, atlasDrops: true })
  const custom = generateTradeRegex([], [], 50, 0, 0, 0, -1, [], 0, 0, true)
  const magic = compileMagicMapPredicate({ kind: 'stat', stat: 'atlasDrops', minimum: 50 })
  const term = custom.slice(1, -1)
  expect(term.startsWith('as d.*')).toBe(true)
  expect(run).toContain(custom)
  expect(magic).toBe(term)
  for (const amount of [0, 49, 50, 100]) {
    const copy = [
      'Item Class: Maps', 'Rarity: Rare', 'Remote Compass', 'Nightmare Map', '--------',
      `Atlas Drops: +${amount}% (augmented)`, 'Item Rarity: +99% (augmented)', 'Monster Pack Size: +33%',
      '--------', 'Item Level: 84', '--------', 'Players are 80% Delirious (implicit)', 'Delirium Reward Type: Armour',
      '--------', '{ Prefix Modifier "Savage" — Damage }', '25% increased Monster Damage',
      '{ Prefix Modifier "Magnifying" }', 'Monsters have 100% increased Area of Effect', 'Monsters fire 2 additional Projectiles',
      '--------', 'Travel to a Map of this tier or lower by using this in a personal Map Device. Maps can only be used once.',
    ]
    expect(copy.filter(line => new RegExp(term, 'i').test(line))).toEqual(amount >= 50 ? [copy[5]] : [])
  }
  expect(generateTradeRegex([], [], 50, 0, 0, 0)).toContain('"m q.*')
})
