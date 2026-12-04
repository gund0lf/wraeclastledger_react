import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import { compatibleShareCore, validBookedCosts } from '../../../shared/covensShareCosts'
import { DEFAULT_SETTINGS } from '../store/useSessionStore'
import { computeCosts } from './profit'
import { buildCovensShare } from './covensShare'
import { parseMapClipboard } from './mapParser'

describe('booked Covens share costs', () => {
  it('records purchase evidence independently of usage, and omits it from compatibility copies', () => {
    const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens', advOriginatorExalt: 100, advOriginatorExaltPrice: 2000 }
    const purchase = buildCovensShare(settings, [])?.originator_purchase
    assert.deepEqual(purchase, { bought: 100, total_paid_chaos: 2000 })
    assert.deepEqual(buildCovensShare({ ...settings, advOriginatorExaltPrice: 0 }, [])?.originator_purchase, { bought: 100, total_paid_chaos: null })
    assert.deepEqual(buildCovensShare({ ...settings, advOriginatorExaltPrice: 0, freeInvestmentPrices: ['advOriginatorExaltPrice'] }, [])?.originator_purchase, { bought: 100, total_paid_chaos: 0 })
    const core = Array(15).fill(null)
    core[0] = 10
    core[12] = { originator_purchase: purchase }
    const wire = JSON.stringify(core)
    assert.equal(compatibleShareCore(wire, true, true, true, true, true), wire)
    assert.deepEqual(JSON.parse(compatibleShareCore(wire, true, true, true, true))[12], {})
  })

  it('separates rolling and device costs before display rounding', () => {
    const atlasTreeUrl = 'https://pathofpathing.com/?v=3.30.0-atlas#AAAA'
    const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens', atlasTreeUrl,
      baseMapCost: 10, chiselType: 'Avarice', chiselPrice: 4, advSplitPrice: 4,
      advChaos: 3, deliriumOrbSpend: [{ type: 'Armoursmith', count: 1, priceEach: 7 }],
      advAstrolabeType: 'Grasping Astrolabe', advAstrolabeCount: 2, advAstrolabePrice: 5,
      ember: { name: 'Allflame Ember of Kulemak', price: 5 },
      threadSlots: [{ name: 'Expedition Thread', count: 5, granted: 2, price: 0.34375 }],
    }
    const base = computeCosts(settings, 6)
    assert.deepEqual(base.bookedItemCosts, { chisel_chaos: 12, delirium_orb_chaos: 7, astrolabe_chaos: 10 })
    assert.deepEqual(computeCosts(DEFAULT_SETTINGS, 6).bookedItemCosts, { chisel_chaos: 0, delirium_orb_chaos: 0, astrolabe_chaos: 0 })
    assert.equal(computeCosts({ ...settings, deliriumOrbSpend: undefined,
      advDeliOrbType: 'Armoursmith', advDeliOrbQtyPerMap: 2, advDeliOrbPriceEach: 1.25 }, 6).bookedItemCosts.delirium_orb_chaos, 15)
    assert.equal(base.mapAndRollingChaos, 62)
    assert.equal(base.threadsAfterSavingsChaos, 10.3125)
    assert.equal(base.totalInvest, 62 + 10.3125 + 12 + 30)
    assert.equal(validBookedCosts(base, Number(base.totalInvest.toFixed(1))), true)
    assert.equal(validBookedCosts(base, 0), false)
    assert.equal(validBookedCosts({ ...base, threadsAfterSavingsChaos: Infinity }, base.totalInvest), false)
    assert.equal(validBookedCosts({ mapAndRollingChaos: 0, threadsAfterSavingsChaos: 0, totalInvest: 0 }, 0), true)
  })

  it('restores the legacy money precision and preserves the operation and paired data', () => {
    const core = [9, [2,'target'], [], [0,112.25], [], [], [], [], [], '', null, null, { delirium: { pairs: [[80,'armour',2]] } }, [62,8.25]]
    const json = JSON.stringify(core)
    const recorded = JSON.stringify([10, ...core.slice(1), [1, 0, 0]])
    assert.equal(compatibleShareCore(recorded, true, true, true, true), recorded)
    assert.equal(compatibleShareCore(recorded, true), json)
    assert.equal(compatibleShareCore(recorded, false), compatibleShareCore(json, false))
    assert.equal(compatibleShareCore(json,true), json)
    const legacy = JSON.parse(compatibleShareCore(json,false))
    assert.deepEqual(legacy, [8,core[1],[],[0,112.3],...core.slice(4,13)])
    assert.equal(compatibleShareCore(JSON.stringify(legacy),false), JSON.stringify(legacy))
  })

  it('keeps the legacy Ember identity and moves mixed enchant spend into the booked base exactly once', () => {
    const ember = { id: 'allflame-ember-of-flesh', price_each: { unit: 'divine', amount: 0.25 } }
    const fields = { ember, ember_used: 1, enchants: [
      { id:'divine-vessel', used: 8, price_each: { unit:'chaos', amount:4 } },
      { id:'royal-visage', used: 1, price_each: { unit:'chaos', amount:25 } },
    ] }
    const core: unknown[] = [9, 0, [10], [20.2,202,210,8,1,100], [], [], [], [], [], '', null, null, fields, [100,10]]
    const json = JSON.stringify(core)
    const projected = JSON.parse(compatibleShareCore(json, true))
    assert.deepEqual(projected[12], {ember:{id:ember.id,price_each:null}})
    assert.deepEqual(projected[13], [182,10])
    assert.deepEqual(projected[3], core[3])
    assert.equal(compatibleShareCore(json,true,true), json)
    assert.deepEqual(JSON.parse(compatibleShareCore(JSON.stringify(projected),true)), projected)
    core[12] = {ember}
    assert.equal(compatibleShareCore(JSON.stringify(core),true), JSON.stringify(core))
  })

  it('pairs rewards only when their level and reward were observed together', () => {
    const map = parseMapClipboard(['Item Class: Maps','Rarity: Rare','Fixture','Map (Tier 16)','--------',
      'Travel to a Map of this tier or lower by using this in a personal Map Device.'].join('\n'))!
    const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens' }
    const known = { ...map, id: 'known', deliriousPct: 80, deliriumRewardTypes: ['Armour'] }
    const levelOnly = { ...map, id: 'level-only', deliriousPct: 40 }
    assert.deepEqual(buildCovensShare(settings,[known,known,levelOnly])?.delirium, {
      resolution:'exact', levels:[[40,1],[80,2]], rewards:[['armour',2]], pairs:[[80,'armour',2]],
    })
    assert.deepEqual(buildCovensShare(settings,[{ ...known, deliriumRewardTypes:['Armour','Currency'] },levelOnly])?.delirium,
      { resolution:'exact', levels:[[40,1],[80,1]], rewards:[['armour',1],['currency',1]] })
  })
})

