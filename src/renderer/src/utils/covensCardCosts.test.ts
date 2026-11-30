import { expect, it } from 'vitest';
import { parseSafeRun } from '../../../shared/safeStrategy';
import fixture from './__fixtures__/safe-strategy-v2.json';
import { bookedDeviceCosts } from './covensCardCosts';

it('weights booked totals by maps and rejects an invalid saved split', () => {
  const raw = { ...fixture.run, setup: { ...fixture.run.setup, chisel: 'None' },
    observed: { ...fixture.run.observed, map_count: 10 },
    economics: { ...fixture.run.economics, total_invest_chaos: 105 },
    covens: { version: 1, threads: [], ember: null, atlas: null, orbs: [], atlas_drops: null, more_threads: null, encounters: null, delirium: null },
    cost_split: { map_and_rolling_chaos: 100, threads_after_savings_chaos: 5 } };
  const run = parseSafeRun(raw);
  expect(bookedDeviceCosts([run], 10)).toEqual({ base: 10, threads: 0.5, enchants: [], ember: 0, chisel: 0 });
  expect(bookedDeviceCosts([run], 11)).toBeNull();
  const mixed = {
    ...raw, setup: { ...raw.setup, chisel: 'Cartographer', scarabs: [] },
    economics: { ...raw.economics, total_invest_chaos: 176 },
    covens: { ...raw.covens, enchants: [
      { id: 'divine-vessel', used: 9, price_each: { unit: 'chaos', amount: 4 } },
      { id: 'royal-visage', used: 1, price_each: { unit: 'chaos', amount: 25 } },
    ] },
  };
  const saved = parseSafeRun(mixed);
  expect(bookedDeviceCosts([saved], 10)).toMatchObject({ chisel: 1, enchants: [
    { id: 'divine-vessel', perMap: 3.6 }, { id: 'royal-visage', perMap: 2.5 },
  ] });
  expect(() => parseSafeRun({ ...mixed, covens: { ...mixed.covens,
    enchants: mixed.covens.enchants.map(row => ({ ...row, used: 10 })) } })).toThrow();
  expect(() => parseSafeRun({ ...raw, cost_split: { ...raw.cost_split, threads_after_savings_chaos: 8 } })).toThrow();
});

