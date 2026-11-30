import { describe, expect, it } from 'vitest';
import { enchantInvestment, type EnchantSetup } from './mapEnchants';
import { buildCovensShare } from './covensShare';
import { DEFAULT_SETTINGS } from '../store/useSessionStore';
import type { MapData } from '../types';
import { compatibleShareCore } from '../../../shared/covensShareCosts';
import { readCopiedEnchant, unknownEnchantReport } from './mapParser';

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
  const resplendence = 'Allflame Ember of Resplendence';
  const wildwood = 'Allflame Ember of the Wildwood';
  const copy = (...lines: string[]) => ({ rawText: ['Item Class: Maps',
    ...lines.map(line => line + ' (enchant)'), 'Travel to a Map of this tier or lower',
    'Note: ~b/o 2 chaos'].join('\r\n') });
  const rarityLines = ['15 Monster Packs in Area are substituted with Packs that do not drop items',
    'Pack Monsters grant increased Item Rarity when slain, up to 400%, decaying over time'];
  const rarityMap = copy(...rarityLines);
  const wispMap = copy('11 Monster Packs in Area are substituted with Wildwood Fiends',
    'Pack Leaders Empower Map Bosses with Wildwood Wisps when slain');

  it('publishes the observed Ember prices once and requires itemized support in either map order', () => {
    const settings = { ...DEFAULT_SETTINGS, leagueName: 'Covens', ...setup('', [], {
      [resplendence]: {price:4}, [wildwood]: {price:10}
    }) };
    for (const copies of [[rarityMap, rarityMap, rarityMap, wispMap], [wispMap, rarityMap, rarityMap, rarityMap]]) {
      const maps = copies as MapData[];
      const fields = buildCovensShare(settings, maps)!;
      expect(fields.ember?.id).toBe('allflame-ember-of-resplendence');
      expect(fields.enchants?.map(row => [row.used, row.price_each?.amount]).sort()).toEqual([[1,10],[3,4]]);
      for (const chisel of [0,8]) {
        const core = JSON.stringify([9,0,[4],[0,62+chisel,0,0,0,100],[],[],[],[],[],'',null,null,fields,[40,0]]);
        expect(compatibleShareCore(core,true,true,true)).toBe(core);
        expect(() => compatibleShareCore(core,true,true)).toThrow('This server supports one');
      }
      const deliberate = buildCovensShare({...settings, mapEnchants: {...settings.mapEnchants, explicitNone:true}},maps)!;
      expect(deliberate).toMatchObject({ ember:null, primary_enchant:'none' });
      const noneCore = JSON.stringify([9,0,[4],[0,62,0,0,0,100],[],[],[],[],[],'',null,null,deliberate,[40,0]]);
      expect(compatibleShareCore(noneCore,true,true,true)).toBe(noneCore);
      expect(() => compatibleShareCore(noneCore,true,true)).toThrow('explicit None');
      expect(buildCovensShare({...settings, mapEnchants: {...settings.mapEnchants, primary:visage}},maps)?.primary_enchant).toBe('royal-visage');
      expect(buildCovensShare(settings, [rarityMap, wispMap] as MapData[])?.ember).toBeNull();
    }
  });

  it('counts each pair of copied Ember lines once and prices both items locally', () => {
    const mixed = enchantInvestment(setup('', [], { [resplendence]: {price:4}, [wildwood]: {price:10} }),
      [wispMap, rarityMap, rarityMap, rarityMap], 4);
    expect(mixed.primary).toBe(resplendence);
    expect(mixed.rows.map(row => [row.name, row.used, row.total])).toEqual([[wildwood,1,10],[resplendence,3,12]]);
    expect(mixed.total).toBe(22);
  });
  it('honours the explicit choice and uses all maps when deciding a majority', () => {
    const copies = [rarityMap, wispMap, rarityMap];
    expect(enchantInvestment(setup(wildwood), copies, 3).primary).toBe(wildwood);
    expect(enchantInvestment({mapEnchants:{...setup('').mapEnchants, explicitNone:true}}, copies, 3).primary).toBe('');
    expect(enchantInvestment(setup(''), [...copies,{}], 4).primary).toBe('');
    expect(enchantInvestment(setup(''), [rarityMap,wispMap], 2).primary).toBe('');
  });
  it('reports unfamiliar and partial signatures without assigning a price or including trade notes', () => {
    const uncertain = copy(rarityLines[0], 'Players in Area are 40% Delirious');
    const parsed = readCopiedEnchant(uncertain);
    expect(parsed).toEqual({name:null,lines:[rarityLines[0]]});
    expect(unknownEnchantReport('Example', parsed!.lines).report.split('\n').slice(1)).toEqual([rarityLines[0]+' (enchant)']);
    expect(readCopiedEnchant(copy('Deified','New enchant effect'))?.name).toBeNull();
    expect(readCopiedEnchant(copy('Delirium Reward Type: Armour','Players in Area are 40% Delirious'))).toBeNull();
    expect(enchantInvestment(setup(vessel,[],{[vessel]:{price:4}}),[deified,uncertain],2)).toMatchObject({
      total:4,unassignedCopies:1,incomplete:true,
    });
  });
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
