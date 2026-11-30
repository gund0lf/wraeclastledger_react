import { describe, expect, it } from 'vitest';
import { enchantInvestment, type EnchantSetup } from './mapEnchants';

const vessel = 'Divine Vessel';
const visage = 'Royal Visage';
const ember = 'Allflame Ember of Flesh';
const deified = { rawText: 'Deified (enchant)' };
const alluring = { rawText: 'Temporal Incursions in Area are Alluring (enchant)' };
const plain = { rawText: 'Item Class: Maps\nTravel to a Map of this tier or lower' };
function setup(primary: string, additional: string[] = [], values: EnchantSetup['values'] = {}) {
  return { mapEnchants: { primary, additional, values } };
}

describe('map enchant investment', () => {
  it('prices each observed enchant and removes a stray row when its map is deleted', () => {
    const settings = setup(vessel, [], { [vessel]: { price: 4 }, [visage]: { price: 25 } });
    const copies = [...Array(58).fill(deified), alluring];
    const mixed = enchantInvestment(settings, copies, 59);
    expect(mixed.rows.map(r => [r.name, r.used, r.total])).toEqual([[vessel,58,232],[visage,1,25]]);
    expect(mixed.total).toBe(257);
    expect(enchantInvestment(settings, copies.slice(0,58), 58).rows.map(r => r.name)).toEqual([vessel]);
  });
  it('uses the selected enchant on uncopied maps and warns when all readable copies disprove it', () => {
    const settings = setup(vessel, [], { [vessel]: { price: 4 } });
    expect(enchantInvestment(settings, [], 3).total).toBe(12);
    expect(enchantInvestment(settings, [plain], 1).rows[0]).toMatchObject({used:0,absent:true,total:0});
    expect(enchantInvestment(settings, [deified,{},plain], 3).rows[0].used).toBe(2);
  });
  it('discovers a missing price with None selected and accepts a deliberately free enchant', () => {
    expect(enchantInvestment(setup(''), [alluring], 1)).toMatchObject({incomplete:true,
      rows:[{name:visage,used:1,missingPrice:true,total:null}]});
    expect(enchantInvestment(setup('',[],{[visage]:{price:0}}), [alluring], 1)).toMatchObject({incomplete:false,total:0});
  });
  it('merges intentional and observed rows and rejects excess manual uses', () => {
    const settings = setup(vessel,[visage],{[vessel]:{maps:2,price:4},[visage]:{maps:1,price:25}});
    expect(enchantInvestment(settings,[],3)).toMatchObject({total:33,incomplete:false});
    expect(enchantInvestment(settings,[],2)).toMatchObject({overallocated:true,incomplete:true});
    expect(enchantInvestment(settings,[deified,alluring,alluring],3).rows.map(row=>row.used)).toEqual([1,2]);
  });
  it('warns about unreadable copies in a mixed run and keeps their cost unassigned', () => {
    const prices = { [vessel]: { price: 4 }, [visage]: { price: 25 } };
    for (const additional of [[], [visage]]) {
      const input = setup(vessel,additional,prices);
      const mixed = enchantInvestment(input, [deified,alluring,{}], 3);
      expect(mixed).toMatchObject({unassignedCopies:1,incomplete:true,total:29});
      expect(mixed.rows.map(row => row.used)).toEqual([1,1]);
      expect(enchantInvestment(input,[deified,alluring,plain],3)).toMatchObject({unassignedCopies:0,incomplete:false,total:29});
    }
  });
  it('preserves legacy Ember pricing and excludes maps with known other enchants', () => {
    const old = { ember:{name:ember,price:7} };
    expect(enchantInvestment(old,[],3).total).toBe(21);
    const result = enchantInvestment(old,[deified,plain,plain],3);
    expect(result.rows.map(r=>[r.name,r.used])).toEqual([[ember,2],[vessel,1]]);
  });
});
