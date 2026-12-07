import {readRareMapPresets} from './rareMapPresets';
import {describe, expect, it} from 'vitest';
import {rareMapChoices} from './rareMapSearch';
import {reviewedIds,workflowSearch} from './rareWorkflowSearch';
import {isRareRegexes} from '../../../shared/rareRegexes';

describe('Rare Map Workflow',()=>{
  const reviewed=rareMapChoices.filter(r=>reviewedIds.includes(r.affix.id));
  const custom=reviewed.filter(r=>r.affix.name!=='Stalwart');
  it('keeps the reviewed searches within the stash budget',()=>{
    expect(reviewed).toHaveLength(13);
    expect(workflowSearch('Prefix',reviewed,'Potential').queries[0]).toHaveLength(220);
    expect(workflowSearch('Prefix',reviewed,'Keeper').queries[0]).toHaveLength(239);
  });
  it('reproduces the tested custom Keeper and applies the chosen reward adjustment',()=>{
    const keeper=workflowSearch('Prefix',custom,'Keeper').queries[0];
    expect(keeper).toHaveLength(246);
    expect(keeper).toContain('cy:..(9[4-9]');
    expect(workflowSearch('Prefix',custom,'Keeper',{stat:'currency',bonus:50}).queries[0]).not.toBe(keeper);
    expect(workflowSearch('Prefix',custom,'Potential',{stat:'currency',bonus:50})).toEqual(workflowSearch('Prefix',custom,'Potential'));
  });
  it('requires three choices for Keeper and handles suffix selections',()=>{
    const suffix=rareMapChoices.filter(r=>r.affix.side==='Suffix');
    expect(workflowSearch('Suffix',suffix.slice(0,2),'Keeper').queries).toEqual([]);
    expect(workflowSearch('Suffix',suffix.slice(0,3),'Keeper').queries[0]).toContain('uffix modifier');
    expect(workflowSearch('Suffix',[],'Potential').queries).toEqual([]);
  });
  it('restores named presets across sessions and accepts older preferences',()=>{
    const preset={name:'Currency',side:'Prefix',selected:reviewedIds,chisel:''};
    expect(readRareMapPresets(undefined)).toEqual([]);
    expect(readRareMapPresets([preset, null, {...preset, name:'broken', selected:[1]},preset])).toEqual([preset]);
  });
  it('bounds optional attachments independently',()=>{
    for(const entry of [{},{potential:'a'},{keeper:'a'.repeat(250)},{potential:'a',keeper:'b'}]) expect(isRareRegexes(entry)).toBe(true);
    for(const entry of [{potential:null},{keeper:'a'.repeat(251)},{keeper:'a\nb'},{other:'a'}]) expect(isRareRegexes(entry)).toBe(false);
  });
});