// Item prices are in their recorded currency. All correction deltas are in chaos.
const equal = (a,b) => Math.abs(a-b) <= 8 * Number.EPSILON * Math.max(1,Math.abs(a),Math.abs(b))
export function costItems(run, atlasSaving) {
  const split = run.cost_split
  const maps = run.observed.map_count
  if (!split || !maps) return []
  const rows = []
  function item(key, name, kind, quantity, quote, multiplier, limit, perMap) {
    const rate = quote?.unit === 'divine' ? run.economics.divine_price_chaos : 1
    if (!quote || !Number.isFinite(quote.amount) || quote.amount < 0 || !Number.isSafeInteger(quantity) ||
        quantity < 0 || !Number.isFinite(rate) || rate <= 0) return null
    return {key,name,kind,quantity,price:quote.amount,unit:quote.unit,multiplier:multiplier*rate,limit,perMap}
  }
  const slots = (run.covens?.threads ?? []).filter(slot => !slot.paused)
  const threads = slots.map(s => item('thread-'+s.slot,s.id,'thread',s.paid,s.price_each,maps,8,true))
  if (!run.thread_cost_corrected && threads.length && threads.every(Boolean)) {
    const gross = threads.reduce((sum,t) => sum + t.quantity*t.price*t.multiplier,0)
    const booked = split.threads_after_savings_chaos
    const saving = gross > 0 && equal(gross,booked) ? 0 : atlasSaving
    if (saving != null && equal(gross*(1-saving),booked))
      rows.push(...threads.map(t=>({...t,multiplier:t.multiplier*(1-saving),saving})))
  }
  const exact = run.cost_breakdown
  const chaos = amount => amount == null ? null : {unit:'chaos',amount}
  const orbs = run.covens?.orbs
  const deli = exact?.delirium
  const orbRows = Array.isArray(orbs) ? orbs.map(o => item(o.id,o.id,'orb',o.used,o.price_each,1,1e7,false))
    : deli ? [item('setup-orb',deli.type,'orb',deli.count_per_map,chaos(deli.price_each_chaos),maps,5,true)] : []
  const astro = exact?.astrolabe
  const advanced = []
  for (const [group, booked] of [[orbRows,run.booked_item_costs?.delirium_orb_chaos],
    [astro ? [item('astrolabe',astro.type,'astrolabe',astro.count,chaos(astro.price_each_chaos),1,2147483647,false)] : [],run.booked_item_costs?.astrolabe_chaos]]) {
    const known = group.filter(Boolean)
    const sum = known.reduce((n,r)=>n+r.quantity*r.price*r.multiplier,0)
    if (booked == null || equal(sum,booked) || (known.length < group.length && sum < booked)) advanced.push(...known)
  }
  const knownSpend = advanced.reduce((sum,r)=>sum+r.quantity*r.price*r.multiplier,0)
  if (knownSpend <= split.map_and_rolling_chaos || equal(knownSpend,split.map_and_rolling_chaos)) rows.push(...advanced)
  return rows
}

export function priceChanges(rows, edits) {
  return edits.map(edit => {
    const row = rows.find(row=>row.key===edit.key)
    if (!row || (row.perMap && edit.quantity !== row.quantity) || !Number.isSafeInteger(edit.quantity) || edit.quantity < 0 || edit.quantity > row.limit ||
        !Number.isFinite(edit.price) || edit.price < 0 || edit.price > 1e9) throw Error('Invalid item correction.')
    return {...row, correctedQuantity:edit.quantity, correctedPrice:edit.price,
      before:row.quantity*row.price*row.multiplier, after:edit.quantity*edit.price*row.multiplier}
  }).filter(r => r.quantity!==r.correctedQuantity || r.price!==r.correctedPrice)
}
