import type { CsvSource, CsvSources, LootItem } from '../types';

export function csvSource(file: File, importedAt: string | null): CsvSource {
  return { name: file.name, path: window.api?.csvFilePath?.(file) || null, importedAt };
}

export function normalizeCsvSources(value: unknown): CsvSources {
  const result: CsvSources = {};
  if (!value || typeof value !== 'object') return result;
  for (const role of ['baseline', 'current'] as const) {
    const source = (value as CsvSources)[role];
    if (source && typeof source.name === 'string') {
      result[role] = {
        name: source.name,
        path: typeof source.path === 'string' ? source.path : null,
        importedAt: typeof source.importedAt === 'string' && Number.isFinite(Date.parse(source.importedAt))
          ? source.importedAt : null,
      };
    }
  }
  return result;
}

/** Match exported fields, including duplicate rows. IDs, enrichment and exclusions belong to the session. */
export function csvRowsMatch(left: LootItem[], right: LootItem[]): boolean {
  if (!left.length || left.length !== right.length) return false;
  const keys = (rows: LootItem[]) => rows.map(row =>
    JSON.stringify([row.name, row.tab, row.quantity, row.price, row.total])).sort();
  const other = keys(right);
  return keys(left).every((key, index) => key === other[index]);
}
