import { expect, it } from 'vitest';
import { csvRowsMatch, normalizeCsvSources } from './lootCsvSources';
import { parseLootCsv } from './lootUtils';

it('matches both tabs and duplicate rows, independently of saved exclusions or order', () => {
  const csv = 'Name,Tab,Qty,Price,Total\nItem,A,2,3,6\nItem,B,1,3,3\nItem,B,1,3,3';
  const original = parseLootCsv(csv);
  expect(csvRowsMatch(original, parseLootCsv(csv).reverse().map(row => ({ ...row, excluded: true })))).toBe(true);
  expect(csvRowsMatch(original, original.slice(1))).toBe(false);
  expect(csvRowsMatch(original, original.map(row => ({ ...row, tab: 'C' })))).toBe(false);
  expect(csvRowsMatch([], [])).toBe(false);
});

it('preserves a matched source without inventing an original import time', () => {
  expect(normalizeCsvSources({ baseline: { name: 'first.csv', importedAt: 'unknown' } }))
    .toEqual({ baseline: { name: 'first.csv', importedAt: null, path: null } });
});
