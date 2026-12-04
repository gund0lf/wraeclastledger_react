import type { SafeRun } from '../../../shared/safeStrategy';

import { originatorCostPerMap } from '../../../shared/originatorPurchase';
import { hasItemizedEmbers } from '../../../shared/covensShareCosts';
import { getManifest } from './gameData';
export function enchantName(id: string) {
  if (id === 'divine-vessel') return 'Divine Vessel';
  if (id === 'royal-visage') return 'Royal Visage';
  return getManifest().embers?.find(item => item.id === id)?.name ?? id;
}

function spend(quote: NonNullable<NonNullable<SafeRun['covens']>['ember']>['price_each'],
  used: number, divinePrice: number | null): number | null {
  if (!used) return 0;
  if (!quote) return null;
  if (quote.unit === 'chaos' || quote.amount === 0) return used * quote.amount;
  return divinePrice && divinePrice > 0 ? used * quote.amount * divinePrice : null;
}

export function bookedDeviceCosts(runs: readonly SafeRun[] | null, mapCount: number | null) {
  if (!runs?.length || !mapCount) return null;
  let mapTotal = 0, threadTotal = 0, emberTotal = 0, chiselTotal = 0, maps = 0;
  const enchantTotals = new Map<string, number | null>();
  let emberKnown = true, chiselKnown = true;
  for (const run of runs) {
    const split = run.cost_split, covens = run.covens, count = run.observed.map_count;
    if (!split || !covens || !count) return null;
    maps += count;
    mapTotal += split.map_and_rolling_chaos;
    threadTotal += split.threads_after_savings_chaos;
    const price = covens.ember?.price_each;
    const rate = run.economics.divine_price_chaos;
    const ember = spend(price ?? null, covens.ember && !hasItemizedEmbers(covens) ? covens.ember_used ?? count : 0, rate);
    let enchantSpend: number | null = 0;
    for (const row of covens.enchants ?? []) {
      const amount = spend(row.price_each, row.used, rate);
      const previous = enchantTotals.get(row.id);
      enchantTotals.set(row.id, previous === null || amount === null ? null : (previous ?? 0) + amount);
      enchantSpend = enchantSpend === null || amount === null ? null : enchantSpend + amount;
    }
    if (ember === null) emberKnown = false;
    else emberTotal += ember;
    if (run.setup.chisel && run.setup.chisel.toLowerCase() !== 'none') {
      const total = run.economics.total_invest_chaos;
      const remainder = ember === null || enchantSpend === null || total === null || run.setup.scarabs.length ? null :
        total - split.map_and_rolling_chaos - split.threads_after_savings_chaos - ember - enchantSpend;
      if (remainder === null || remainder < -0.05) chiselKnown = false;
      else chiselTotal += Math.max(0, remainder);
    }
  }
  const orb = originatorCostPerMap(runs, mapCount);
  return maps === mapCount ? { base: mapTotal / maps - (orb ?? 0), ...(orb === null ? {} : { originator: orb }), threads: threadTotal / maps,
    enchants: Array.from(enchantTotals, ([id, amount]) => ({ id, perMap: amount === null ? null : amount / maps })),
    ember: emberKnown ? emberTotal / maps : null, chisel: chiselKnown ? chiselTotal / maps : null } : null;
}

