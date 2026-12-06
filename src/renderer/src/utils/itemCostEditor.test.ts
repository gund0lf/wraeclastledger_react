import { describe,it,expect } from 'vitest'
import type { SafeRun } from '../../../shared/safeStrategy'
import { recordedCostItems,itemCostPreview } from './itemCostEditor'
import { validStrategyEdit } from '../../../shared/strategyEdits'
const run = () => ({
  ordinal:1,observed:{map_count:320},economics:{total_invest_chaos:510,net_profit_chaos:2000,divine_price_chaos:140},
  cost_split:{map_and_rolling_chaos:430,threads_after_savings_chaos:80},booked_item_costs:{chisel_chaos:0,delirium_orb_chaos:50,astrolabe_chaos:80},
  covens:{threads:[{slot:1,id:'breach-thread',paid:1,granted:0,paused:false,price_each:{unit:'chaos',amount:0.25}}],
    orbs:[{id:'deli-fine',used:10,price_each:{unit:'chaos',amount:5}}]},
  cost_breakdown:{astrolabe:{type:'Grasping Astrolabe',count:2,price_each_chaos:40}}
}) as unknown as SafeRun

describe('itemized cost handoff',()=>{
  it('uses the verified allocation only while chisel edits are enabled',()=>{
    for (const split of [false,true]) {
      const r=run()
      r.chisel_quote={name:'Divination',maps:320,price:1,split}
      const preview=(allow:boolean)=>itemCostPreview(r,[],{},{chisel_price:2},undefined,false,allow)
      expect(preview(false).changed).toBe(false)
      expect(preview(true).delta).toBe(split ? 160 : 320)
      expect(preview(true).correction).toEqual({ordinal:1,chisel_price:2})
      delete r.chisel_quote
      expect(preview(true).changed).toBe(false)
    }
  })
  it('sends unit edits and the map addition independently, and counts each once',()=>{
    const r=run(), rows=recordedCostItems(r,null)
    const p=itemCostPreview(r,rows,{'thread-1':{price:'0.30'},'deli-fine':{quantity:12,price:6},astrolabe:{quantity:3,price:35}},{},20,false)
    expect(p.correction.map_and_rolling_chaos).toBe(6830)
    expect(p.correction.threads_after_savings_chaos).toBeUndefined()
    expect(p.totals.map_and_rolling_chaos).toBe(6877)
    expect(p.investment).toBe(6973)
    expect(p.net).toBe(-4463)
    expect(validStrategyEdit({kind:'correct_run_costs',intent:{strategy_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',revision:1,runs:[p.correction]}})).toBe(true)
  })
  it('never changes the setup count and keeps the existing total editor independent',()=>{
    const r=run(), rows=recordedCostItems(r,null)
    expect(()=>itemCostPreview(r,rows,{'thread-1':{quantity:2}},{},'',false)).toThrow()
    const p=itemCostPreview(r,rows,{'thread-1':{price:0.5},astrolabe:{price:50}},{map_and_rolling_chaos:40,threads_after_savings_chaos:120},undefined,true)
    expect(p.correction).toEqual({ordinal:1,map_and_rolling_chaos:40,threads_after_savings_chaos:120})
    expect(p.investment).toBe(160)
  })
  it('handles a zero slot with a recorded price and hides absent or legacy-only items',()=>{
    const r=run()
    r.covens!.threads!.push({...r.covens!.threads![0],slot:2,paid:0})
    expect(recordedCostItems(r,null).some(row=>row.key==='thread-2')).toBe(true)
    r.covens!.orbs=null; r.display_cost_breakdown=r.cost_breakdown; r.cost_breakdown=null
    expect(recordedCostItems(r,null).every(row=>row.kind==='thread')).toBe(true)
  })
  it('keeps zero-net edits and ignores drafts from inactive edit modes',()=>{
    const r=run(), rows=recordedCostItems(r,null)
    const p=itemCostPreview(r,rows,{'deli-fine':{quantity:12},astrolabe:{price:35}},{map_and_rolling_chaos:''},'',false)
    expect(p.changed).toBe(true);expect(p.investment).toBe(510);expect(p.correction.item_costs).toHaveLength(2)
  })
})
