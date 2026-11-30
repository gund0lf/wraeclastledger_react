import type { SessionSettings } from '../types';
import { deliOrbItemName, type getDeviceMarketPrice } from './itemIcons';
import { enchantInvestment, enchantSetup, isEmber } from './mapEnchants';
import { deviceInvestment } from './profit';

type MarketType = Parameters<typeof getDeviceMarketPrice>[2];
type Field = { name: string; type: MarketType; fill: (next: SessionSettings, price: number) => void };
export const rollingQuotes = [
  ['advExalt', 'advExaltPrice', 'Exalted Orb'],
  ['advOriginatorExalt', 'advOriginatorExaltPrice', "Originator's Exalted Orb"],
  ['advAlch', 'advAlchPrice', 'Orb of Alchemy'],
  ['advScour', 'advScourPrice', 'Orb of Scouring'],
] as const;

export function investmentMarketFields(settings: SessionSettings, maps: readonly {rawText?: string}[]): Field[] {
  const fields: Field[] = [];
  const free = new Set(settings.freeInvestmentPrices);
  const oneType = deviceInvestment(settings).oneType;
  settings.threadSlots?.forEach((slot, index) => {
    if (!slot.name || slot.price || slot.free || slot.paused || oneType && index > 0) return;
    fields.push({ name: slot.name, type: 'Thread', fill: (next, price) => {
      next.threadSlots = next.threadSlots?.map((row, i) => i === index ? {...row, price} : row);
    }});
  });
  for (const row of enchantInvestment(settings, maps, maps.length).rows) {
    if (row.price !== null) continue;
    fields.push({ name: row.name, type: isEmber(row.name) ? 'AllflameEmber' : 'Fragment', fill: (next, price) => {
      const setup = enchantSetup(next);
      next.mapEnchants = {...setup, values:{...setup.values, [row.name]:{...setup.values[row.name],price}}};
    }});
  }
  for (const [qty, key, name] of rollingQuotes) {
    const count = settings[qty] ?? 0;
    if (count > 0 && !settings[key] && !free.has(key))
      fields.push({name, type:'Currency', fill:(next, price) => {next[key] = count * price;}});
  }
  settings.deliriumOrbSpend?.forEach((orb,index) => {
    const name = deliOrbItemName(orb.type);
    if (!name || orb.priceEach !== null) return;
    fields.push({name, type:'DeliriumOrb', fill:(next, price) => {
      next.deliriumOrbSpend = next.deliriumOrbSpend?.map((row,i) => i === index ? {...row,priceEach:price} : row);
    }});
  });
  const deli = deliOrbItemName(settings.advDeliOrbType);
  if (!settings.deliriumOrbSpend && deli && !settings.advDeliOrbPriceEach && !free.has('deli:'+settings.advDeliOrbType))
    fields.push({name:deli,type:'DeliriumOrb',fill:(next,price) => {next.advDeliOrbPriceEach=price;}});
  if (settings.advAstrolabeType && !settings.advAstrolabePrice && !free.has('astrolabe:'+settings.advAstrolabeType))
    fields.push({name:settings.advAstrolabeType,type:'Astrolabe',fill:(next,price) => {next.advAstrolabePrice=price;}});
  settings.scarabs?.forEach((slot,i) => {
    if (!slot.name || slot.cost || free.has('scarab:'+i+':'+slot.name)) return;
    fields.push({name:slot.name,type:'Scarab',fill:(next,price) => {
      next.scarabs = next.scarabs.map((row,index) => index === i ? {...row,cost:price} : row);
    }});
  });
  return fields;
}
