import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../store/useSessionStore';
import { chiselInvestment } from './chiselInvestment';
import { computeCosts } from './profit';
import { investmentCompleteness } from './investmentCompleteness';
import { computeCompactShareBudget } from './exportBudget';
import { CHISEL_CARD_LINE } from '../../../shared/chiselCard';
import { isChiselCard } from '../../../shared/chiselCard';
import { covensFormatSupport } from '../../../shared/authorHandoff';
const av = {name:'Avarice', maps:0, price:4};
const div = {name:'Divination', maps:0, price:2};
const settings = {...DEFAULT_SETTINGS,leagueName:'Covens',chiselRows:[av,div]};
const maps = (a:number,d:number,none=0) => Array.from({length:a+d+none},(_,i)=>({
  rawText:'',quality:i<a+d?20:0,qualityType:i<a?'Currency':i<a+d?'Divination Cards':'Standard'
}));
it('uses saved prices as maps arrive and clears the unused warning',()=>{
  expect(chiselInvestment(settings,[]).warning).toBeNull();
  const x=chiselInvestment(settings,maps(30,0));
  expect(x.spend).toBe(120);
  expect(x.counted).toBeUndefined();
  expect(x.warning?.title).toBe('Divination not detected yet');
  expect(chiselInvestment(settings,maps(30,1))).toMatchObject({spend:122,warning:null});
  expect(computeCosts(settings,100,maps(60,40)).bookedItemCosts.chisel_chaos).toBe(320);
  expect(computeCosts({...settings,advSplitPrice:1},100,maps(60,40)).bookedItemCosts.chisel_chaos).toBe(160);
});
it('preserves booked legacy costs and counts a single type on part of a session',()=>{
  const actual=maps(60,0,40);
  expect(computeCosts({...settings,chiselRows:undefined,chiselType:'Avarice',chiselPrice:4},100,actual).bookedItemCosts.chisel_chaos).toBe(400);
  expect(chiselInvestment(settings,actual)).toMatchObject({spend:240,counted:[{maps:60,price:4,name:'Avarice'}]});
  expect(chiselInvestment({...settings,chiselRows:[{...av,manual:true,maps:70}]},actual).spend).toBe(280);
});
it('leaves blank unused prices out and accepts an intentional zero price',()=>{
  const bare={...settings,chiselRows:[av,{...div,price:null}]};
  expect(investmentCompleteness(bare,maps(100,0)).hasIncompleteCosts).toBe(false);
  expect(investmentCompleteness(bare,maps(60,40)).hasIncompleteCosts).toBe(true);
  expect(investmentCompleteness({...settings,chiselRows:[av,{...div,price:0}]},maps(60,40)).hasIncompleteCosts).toBe(false);
  expect(investmentCompleteness({...settings,chiselRows:[]},maps(60,40)).hasIncompleteCosts).toBe(true);
});
it.each([[av,av],[av,{...div,maps:60,manual:true}],[av,{...div,maps:0.5,manual:true}],[av,{...div,name:''}]])('refuses malformed rows %o and %o',(a,b)=>{
  const x={...settings,chiselRows:[a,b]};
  expect(investmentCompleteness(x,maps(60,40)).hasIncompleteCosts).toBe(true);
  expect(computeCosts(x,100,maps(60,40)).bookedItemCosts.chisel_chaos).toBe(0);
});
it('reserves the complete header only when required, independently of user text',()=>{
  const body='**Notes:** **Chisels:** Use Avarice';
  const plain=computeCompactShareBudget('',body,body,0,null);
  expect(plain.notesMax-computeCompactShareBudget('',body,body,0,null,true).notesMax).toBe(CHISEL_CARD_LINE.length);
  expect(CHISEL_CARD_LINE.length).toBe(59);
  expect(isChiselCard(CHISEL_CARD_LINE+'content')).toBe(true);
  expect(isChiselCard('wls2.card unknown\ncontent')).toBe(false);
});
it('requires explicit counted-format support with all cost dependencies',()=>{
  const base={schema_version:1,epoch:'12345678-1234-4234-8234-123456789012',author_actions_available:true};
  expect(covensFormatSupport(base,'mixed-chisels-v1')).toBe(false);
  expect(covensFormatSupport({...base,share_formats:['mixed-chisels-v1']},'mixed-chisels-v1')).toBeNull();
  expect(covensFormatSupport({...base,share_formats:['covens-v1','covens-costs-v1','covens-enchants-v1','covens-enchants-v2','booked-item-costs-v1','mixed-chisels-v1']},'mixed-chisels-v1')).toBe(true);
});

 it('reads counted card bodies from the map heading even when the title resembles a count', async () => {
   const {parseDiscordExport} = await import('./parseDiscordExport');
   const text = '[WraeclastLedger Session]\n📦 **100 maps** | **Type:** 6-mod | **Multiplier:** 1.00×\n🪨 **Chisels:** Avarice · 60 maps × 4c | Divination · 40 maps × 2c\n🏆 **League:** Covens\n📝 **Strategy:** Maps: 45';
   expect(parseDiscordExport(text)).toMatchObject({mapCount:100,chiselTypes:['Avarice','Divination']});
   expect(parseDiscordExport(text.replace('Chisels:', 'Future costs:'))).toBeNull();
   expect(parseDiscordExport('wls3.card\n'+text)).toBeNull();
 });
