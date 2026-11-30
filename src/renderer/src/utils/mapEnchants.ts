import type { SessionSettings } from '../types';
import { hasVerifiedEnchant, readCopiedEnchant } from './mapParser';

export const knownEnchants = ['Divine Vessel', 'Royal Visage'] as const;
export type EnchantSettings = Pick<SessionSettings, 'mapEnchants' | 'ember'>;
export type EnchantSetup = NonNullable<EnchantSettings['mapEnchants']>;
export const isEmber = (name: string) => name.startsWith('Allflame Ember of ');

export function enchantSetup(settings: EnchantSettings): EnchantSetup {
  if (settings.mapEnchants) return settings.mapEnchants;
  const ember = settings.ember;
  return { primary: ember?.name ?? '', additional: [],
    values: ember?.name ? { [ember.name]: { price: ember.price || undefined } } : {} };
}

export function enchantInvestment(settings: EnchantSettings, maps: readonly { rawText?: string }[], mapCount: number) {
  const setup = enchantSetup(settings);
  const observed = new Map<string, number>();
  let readable = 0;
  let unrecognised = 0;
  for (const map of maps) {
    const enchant = readCopiedEnchant(map);
    if (enchant !== undefined) readable++;
    if (enchant?.name) observed.set(enchant.name, (observed.get(enchant.name) ?? 0) + 1);
    else if (enchant) unrecognised++;
  }
  const majority = [...observed].find(([, count]) => count > mapCount / 2)?.[0];
  const primary = setup.primary || (setup.explicitNone ? '' : majority ?? '');
  const configured = [setup.primary, ...setup.additional].filter(Boolean);
  const names = [...new Set([...configured, ...observed.keys()])];
  const plannedCount = configured.reduce((sum, name) => sum + (setup.values[name]?.maps ?? 0), 0);
  const totalMaps = mapCount || plannedCount;
  const unknown = Math.max(0, totalMaps - readable);
  const mixed = names.length > 1;
  const unassignedCopies = unrecognised + (mixed && readable > 0 ? unknown : 0);
  const identifiedMaps = [...observed.values()].reduce((sum, count) => sum + count, 0);
  const rows = names.map(name => {
    const ember = isEmber(name), value = setup.values[name];
    const detected = observed.get(name) ?? 0;
    const intentional = configured.includes(name);
    const manual = intentional && (!hasVerifiedEnchant(name) || readable === 0) && configured.length > 1;
    let used: number;
    if (manual) used = value?.maps ?? 0;
    else if (ember && !hasVerifiedEnchant(name)) used = Math.max(0, totalMaps - identifiedMaps - unassignedCopies);
    else used = detected + (name === setup.primary && !mixed ? unknown : 0);
    const missingUsage = manual && value?.maps === undefined;
    const price = value?.price ?? null;
    const missingPrice = price === null && (used > 0 || !totalMaps && intentional);
    return { name, price, used, manual, detected, intentional, missingUsage, missingPrice,
      absent: intentional && hasVerifiedEnchant(name) && totalMaps > 0 && readable === totalMaps && !detected,
      total: missingUsage || missingPrice ? null : used * (price ?? 0) };
  });
  const overallocated = rows.reduce((sum, row) => sum + row.used, 0) > totalMaps;
  const total = rows.reduce((sum, row) => sum + (row.total ?? 0), 0);
  return { primary, rows, totalMaps, total, overallocated, unassignedCopies, incomplete: unassignedCopies > 0 || overallocated || rows.some(row => row.missingUsage || row.missingPrice) };
}
