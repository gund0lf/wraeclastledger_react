/** Optional evidence on core 9. The readable run identity retains its one-decimal investment. */
export interface BookedShareCosts {
  mapAndRollingChaos: number
  threadsAfterSavingsChaos: number
  totalInvest: number
}

export function validBookedCosts(costs: BookedShareCosts, reported: number): boolean {
  const { mapAndRollingChaos, threadsAfterSavingsChaos, totalInvest } = costs
  if (![reported, mapAndRollingChaos, threadsAfterSavingsChaos, totalInvest].every(n => Number.isFinite(n) && n >= 0)) return false
  const sum = mapAndRollingChaos + threadsAfterSavingsChaos
  return Number.isFinite(sum) && (sum <= totalInvest || sum - totalInvest <= Number.EPSILON * totalInvest)
    && (reported === totalInvest || reported === Number(totalInvest.toFixed(1)))
}

export function readBookedShareCosts(core: unknown[]): BookedShareCosts | null {
  const money = core[3], split = core[13]
  if (core[0] !== 9 || core.length !== 14 || !Array.isArray(money) || money.length !== 6 ||
    !Array.isArray(split) || split.length !== 2) return null
  const costs = { mapAndRollingChaos: split[0], threadsAfterSavingsChaos: split[1], totalInvest: money[1] }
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
export function compatibleShareCore(json: string, costsSupported: boolean, enchantsSupported = false, mixedEmbersSupported = false): string {
  const core = JSON.parse(json)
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
