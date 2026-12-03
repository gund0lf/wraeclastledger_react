/**
 * lootUtils.ts
 *
 * Pure utilities for loot CSV parsing and baseline diff computation.
 * No React or store dependencies — safe to test in isolation.
 */

import { v4 as uuidv4 } from 'uuid';
import { LootCategory, LootItem } from '../types';

export interface DiffRow {
  name: string;
  tab: string;
  delta: number;
  baseQty: number;
  currQty: number;
  baseTotal: number;
  currTotal: number;
  category?: LootCategory;
}

function groupItems(items: LootItem[]): Map<string, { item: LootItem; quantity: number; total: number }> {
  const grouped = new Map<string, { item: LootItem; quantity: number; total: number }>();
  for (const item of items) {
    const group = grouped.get(item.name) ?? { item, quantity: 0, total: 0 };
    group.quantity += parseInt(item.quantity, 10) || 0;
    group.total += item.total;
    grouped.set(item.name, group);
  }
  return grouped;
}

export function lootValueChange(row: DiffRow) {
  const unit = row.currQty > 0 ? row.currTotal / row.currQty
    : row.baseQty > 0 ? row.baseTotal / row.baseQty : 0;
  const inventoryFlow = (row.currQty - row.baseQty) * unit;
  return { inventoryFlow, marketRevaluation: row.delta - inventoryFlow };
}

/** Rank the price movement of included items independently of their quantity gains or losses. */
export function marketRevaluationBreakdown(rows: DiffRow[]) {
  const changes = rows.map(row => ({ row, change: lootValueChange(row).marketRevaluation }))
    // Decimal CSV totals can leave a floating-point residue when only quantity changed.
    .filter(({ row, change }) => Math.abs(change) > Number.EPSILON * 4 * Math.max(1, row.baseTotal, row.currTotal))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.row.name.localeCompare(b.row.name));
  const limit = 6;
  const rest = changes.slice(limit);
  return {
    items: changes.slice(0, limit),
    otherCount: rest.length,
    otherChange: rest.reduce((sum, item) => sum + item.change, 0),
  };
}

/** Project the two imported snapshots onto the rows selected for farm profit. */
export function includedLootDiff(baseline: LootItem[], current: LootItem[], baselineTotal: number) {
  const excludedItems = current.filter(item => item.excluded);
  const included = excludedItems.length ? current.filter(item => !item.excluded) : current;
  const rawReturn = included.reduce((sum, item) => sum + item.total, 0);
  if (!baseline.length || !excludedItems.length) {
    const rows = diffLootItems(baseline, included, true);
    return { rows, rawReturn, baselineTotal, excludedDrops: excludedItems.map(item => ({ name: item.name, value: item.total })) };
  }

  const excludedNames = new Set(excludedItems.map(item => item.name));
  const includedByName = groupItems(included);
  const accountedRows: DiffRow[] = [];
  const excludedDrops: { name: string; value: number }[] = [];
  let includedBaselineTotal = baselineTotal;
  for (const row of diffLootItems(baseline, current, true)) {
    if (!excludedNames.has(row.name)) {
      accountedRows.push(row);
      continue;
    }
    let excludedFlow = lootValueChange(row).inventoryFlow;
    const kept = includedByName.get(row.name);
    if (kept) {
      // CSVs identify stacks by name even when moved between tabs. Excluding some
      // copies consumes gains first. Removing held copies offsets their opening value.
      const held = Math.min(row.currQty - kept.quantity, Math.max(0, row.baseQty - kept.quantity));
      const heldValue = row.baseQty > 0 ? row.baseTotal * held / row.baseQty : 0;
      const baseTotal = row.baseTotal - heldValue;
      const retained = {
        ...row, tab: kept.item.tab, category: kept.item.category ?? row.category,
        baseQty: row.baseQty - held, baseTotal, currQty: kept.quantity,
        currTotal: kept.total, delta: kept.total - baseTotal,
      };
      accountedRows.push(retained);
      includedBaselineTotal -= heldValue;
      excludedFlow -= lootValueChange(retained).inventoryFlow;
    } else {
      includedBaselineTotal -= row.baseTotal;
    }
    if (excludedFlow > 0) excludedDrops.push({ name: row.name, value: excludedFlow });
  }
  return { rows: accountedRows, rawReturn, baselineTotal: includedBaselineTotal, excludedDrops };
}

/**
 * Parse a WealthyExile CSV export into LootItems.
 * Handles quoted fields, BOM, CRLF, and malformed rows gracefully.
 * Returns items sorted by total value descending.
 */
export const parseLootCsv = (csv: string): LootItem[] => {
  const clean = csv.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const items: LootItem[] = [];
  for (let i = 1; i < lines.length; i++) {
    const parts: string[] = [];
    let cur = ''; let inQuote = false;
    for (const ch of lines[i]) {
      if (ch === '"') { inQuote = !inQuote; continue; }
      if (ch === ',' && !inQuote) { parts.push(cur); cur = ''; continue; }
      cur += ch;
    }
    parts.push(cur);
    if (parts.length < 5) continue;
    const [n, t, q, p] = parts.map((s) => s.trim());
    const total = parseFloat(parts[4].trim());
    if (!n || isNaN(total)) continue;
    items.push({ id: uuidv4(), name: n, tab: t, quantity: q, price: p, total, excluded: false });
  }
  return items.sort((a, b) => b.total - a.total);
};

/**
 * Compute the delta between a baseline and a current loot snapshot.
 * A quantity change remains visible even if repricing exactly offsets its value.
 * Returns rows sorted by delta descending (biggest gains first).
 */
export function diffLootItems(baseline: LootItem[], current: LootItem[], allValues = false): DiffRow[] {
  const bMap = groupItems(baseline);
  const cMap = groupItems(current);
  const rows: DiffRow[] = [];
  for (const name of new Set([...bMap.keys(), ...cMap.keys()])) {
    const b = bMap.get(name), c = cMap.get(name);
    const delta = (c?.total ?? 0) - (b?.total ?? 0);
    if (!allValues && Math.abs(delta) < 0.01 && (b?.quantity ?? 0) === (c?.quantity ?? 0)) continue;
    rows.push({
      name, tab: c?.item.tab ?? b?.item.tab ?? '', delta,
      baseQty: b?.quantity ?? 0,
      currQty: c?.quantity ?? 0,
      baseTotal: b?.total ?? 0,
      currTotal: c?.total ?? 0,
      category: c?.item.category ?? b?.item.category,
    });
  }
  return rows.sort((a, b) => b.delta - a.delta);
}
