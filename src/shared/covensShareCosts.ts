export interface BookedItemCosts {
  chisel_chaos: number
  delirium_orb_chaos: number
  astrolabe_chaos: number
}

function withinBookedTotal(sum: number, total: number): boolean {
  return Number.isFinite(sum) && sum - total <= 4 * Number.EPSILON * total
}

/** Original run evidence. Run identity uses the readable investment. */
export interface BookedShareCosts {
  mapAndRollingChaos: number
  threadsAfterSavingsChaos: number
  totalInvest: number
  chiselRows?: {name:string;maps:number;price:number|null;split:boolean}[]
  bookedItemCosts?: BookedItemCosts
}

export function validBookedCosts(costs: BookedShareCosts, reported: number): boolean {
  const { mapAndRollingChaos, threadsAfterSavingsChaos, totalInvest } = costs
  if (![reported, mapAndRollingChaos, threadsAfterSavingsChaos, totalInvest].every(n => Number.isFinite(n) && n >= 0)) return false
  const sum = mapAndRollingChaos + threadsAfterSavingsChaos
  const items = costs.bookedItemCosts
  if (items && (![items.chisel_chaos, items.delirium_orb_chaos, items.astrolabe_chaos].every(n => Number.isFinite(n) && n >= 0)
    || !withinBookedTotal(items.delirium_orb_chaos + items.astrolabe_chaos, mapAndRollingChaos)
    || !withinBookedTotal(sum + items.chisel_chaos, totalInvest))) return false
  return Number.isFinite(sum) && (sum <= totalInvest || sum - totalInvest <= Number.EPSILON * totalInvest)
    && (reported === totalInvest || reported === Number(totalInvest.toFixed(1)))
}

export function readBookedShareCosts(core: unknown[]): BookedShareCosts | null {
  const money = core[3], split = core[13]
  if (!((core[0] === 9 && core.length === 14) || (core[0] === 10 && core.length === 15) || (core[0] === 11 && core.length === 16)) || !Array.isArray(money) || money.length !== 6 ||
    !Array.isArray(split) || split.length !== 2) return null
  const items = core[14]
  if ((core[0] === 10 || core[0] === 11) && (!Array.isArray(items) || items.length !== 3)) return null
  const costs: BookedShareCosts = { mapAndRollingChaos: split[0], threadsAfterSavingsChaos: split[1], totalInvest: money[1] }
  if (Array.isArray(items)) costs.bookedItemCosts = { chisel_chaos: items[0], delirium_orb_chaos: items[1], astrolabe_chaos: items[2] }
  return validBookedCosts(costs, costs.totalInvest) ? costs : null
}

type LegacyQuote = { unit: 'divine' | 'chaos'; amount: number } | null

function legacySpend(quote: LegacyQuote, used: number, divinePrice: number): number {
  if (!used) return 0
  if (!quote || (quote.unit === 'divine' && quote.amount > 0 && !(divinePrice > 0)))
    throw new Error('A current-run enchant price is required for the compatibility copy.')
  return used * quote.amount * (quote.unit === 'divine' ? divinePrice : 1)
}

export function hasItemizedEmbers(fields: { enchants?: { id: string }[] } | null | undefined): boolean {
  return fields?.enchants?.some(row => row.id.startsWith('allflame-ember-of-')) === true
}

export function needsEnchantV2(fields: { primary_enchant?: string | null; enchants?: { id: string }[] } | null | undefined): boolean {
  return fields?.primary_enchant === 'none' || hasItemizedEmbers(fields)
}

/** Clipboard and older server formats cannot represent per-enchant usage. */
export function compatibleShareCore(json: string, costsSupported: boolean, enchantsSupported = false, mixedEmbersSupported = false, bookedItemsSupported = false, purchaseSupported = false, rollsSupported = false): string {
  const core = JSON.parse(json)
  if (!rollsSupported && core[12]?.encounters?.rolls) {
    delete core[12].encounters.rolls
    json = JSON.stringify(core)
  }
  // Compatibility copies retain the full investment even if the purchase detail is omitted.
  if ((!purchaseSupported || !bookedItemsSupported || !costsSupported) && core[12]?.originator_purchase) {
    delete core[12].originator_purchase
    json = JSON.stringify(core)
  }
  if (core[0] === 10) {
    if (costsSupported && bookedItemsSupported) return json
    core.pop()
    core[0] = 9
    json = JSON.stringify(core)
  }
  if (core[0] !== 8 && core[0] !== 9) return json
  const fields = core[12]
  if (fields?.primary_enchant === 'none' && !(mixedEmbersSupported && enchantsSupported && costsSupported && core[0] === 9))
    throw new Error('This server cannot preserve an explicit None enchant selection.')
  if (hasItemizedEmbers(fields) && !(mixedEmbersSupported && enchantsSupported && costsSupported && core[0] === 9))
    throw new Error('This server supports one Allflame Ember type per run. Both Ember costs are included in your local investment.')
  if (!enchantsSupported && fields) {
    const { enchants, ember_used, primary_enchant, deified_maps, ...previous } = fields
    if (enchants || ember_used !== undefined || primary_enchant !== undefined || deified_maps !== undefined) {
      const maps = core[2][0], rate = core[3][5]
      let folded = 0
      for (const row of enchants ?? []) folded += legacySpend(row.price_each, row.used, rate)
      if (previous.ember && ember_used !== undefined && ember_used !== maps) {
        folded += legacySpend(previous.ember.price_each, ember_used, rate)
        previous.ember = { ...previous.ember, price_each: null }
      }
      core[12] = previous
      if (core[0] === 9) core[13][0] += folded
      json = JSON.stringify(core)
    }
  }
  if (costsSupported || core[0] !== 9) return json
  const legacy = core.slice(0, 13)
  legacy[0] = 8
  legacy[3][1] = Number(core[3][1].toFixed(1))
  return JSON.stringify(legacy)
}
