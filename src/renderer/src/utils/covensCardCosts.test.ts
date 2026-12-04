import { expect, it } from 'vitest';
import { parseSafeRun } from '../../../shared/safeStrategy';
import fixture from './__fixtures__/safe-strategy-v2.json';
import { bookedDeviceCosts } from './covensCardCosts';

it('allocates the purchase across all covered maps and preserves the combined cost for incomplete evidence', () => {
  const makeRun = (maps: number, bought: number, paid: number | null) => parseSafeRun({
    ...fixture.run, observed: { ...fixture.run.observed, map_count: maps },
    economics: { ...fixture.run.economics, total_invest_chaos: 10 * maps + (paid ?? 0) },
    covens: { version: 1, threads: [], ember: null, atlas: null, orbs: [], atlas_drops: null,
      more_threads: null, encounters: null, delirium: null, originator_purchase: { bought, total_paid_chaos: paid } },
    cost_split: { map_and_rolling_chaos: 5 * maps + (paid ?? 0), threads_after_savings_chaos: 3 * maps }
  });
  const first = makeRun(80, 100, 2000), second = makeRun(40, 0, 0);
  expect(bookedDeviceCosts([first], 80)).toMatchObject({ base: 5, originator: 25 });
  expect(bookedDeviceCosts([first, second], 120)?.originator).toBeCloseTo(2000 / 120);
  expect(bookedDeviceCosts([makeRun(80, 100, 0)], 80)).toMatchObject({ base: 5, originator: 0 });
  expect(bookedDeviceCosts([makeRun(80, 100, null)], 80)).not.toHaveProperty('originator');
  delete second.covens!.originator_purchase;
  expect(bookedDeviceCosts([first, second], 120)).not.toHaveProperty('originator');
  expect(bookedDeviceCosts([first, second], 120)?.base).toBeCloseTo(2600 / 120);
});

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

