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

export function compatibleShareCore(json: string, costsSupported: boolean): string {
  if (costsSupported) return json
  const core = JSON.parse(json)
  if (core[0] !== 9) return json
  const legacy = core.slice(0, 13)
  legacy[0] = 8
  legacy[3][1] = Number(core[3][1].toFixed(1))
  return JSON.stringify(legacy)
}
