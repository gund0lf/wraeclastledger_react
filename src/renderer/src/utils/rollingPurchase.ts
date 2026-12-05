import type { SessionSettings } from '../types';

export const rollingQuotes = [
  ['advExalt', 'advExaltPrice', 'Exalted Orb'],
  ['advOriginatorExalt', 'advOriginatorExaltPrice', "Originator's Exalted Orb"],
  ['advAlch', 'advAlchPrice', 'Orb of Alchemy'],
  ['advScour', 'advScourPrice', 'Orb of Scouring'],
] as const;
export type RollingPriceKey = typeof rollingQuotes[number][1];

export function withRollingPrice(settings: SessionSettings, key: RollingPriceKey, entry: string): SessionSettings {
  const unitPrices = { ...settings.rollingUnitPrices };
  const free = new Set(settings.freeInvestmentPrices);
  let total: number;
  if (entry.startsWith('x')) {
    const unitPrice = Number(entry.slice(1));
    const [quantityKey] = rollingQuotes.find(([, priceKey]) => priceKey === key)!;
    total = rollingTotal(settings[quantityKey] ?? 0, unitPrice);
    unitPrices[key] = unitPrice;
  } else {
    total = Number(entry);
    delete unitPrices[key];
  }
  if (entry === '0' || entry === 'x0') free.add(key);
  else free.delete(key);
  return { ...settings, [key]: total, rollingUnitPrices: unitPrices, freeInvestmentPrices: [...free] };
}

export function rollingTotal(quantity: number, unitPrice: number): number {
  return Number((quantity * unitPrice).toFixed(2));
}
