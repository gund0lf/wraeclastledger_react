import type { SessionSettings } from '../types';
import { parsedChiselCounts } from './parsedChisels';
import { CHISEL_TYPES } from './constants';

type Row = NonNullable<SessionSettings['chiselRows']>[number];
type Capture = { quality?: number; qualityType?: string; rawText?: string };

export function chiselInvestment(settings: SessionSettings, maps: readonly Capture[], mapCount = maps.length) {
  const legacy = settings.chiselRows === undefined || settings.leagueName !== 'Covens';
  const detected = parsedChiselCounts(maps);
  const counts = new Map(detected.map(r => [r.name, r.maps]));
  const rows: Row[] = legacy ? [] : (settings.chiselRows ?? []).map(r => ({
    ...r, maps: r.manual ? r.maps : counts.get(r.name) ?? 0,
  }));
  if (!legacy) for (const r of detected) {
    if (!rows.some(row => row.name === r.name)) rows.push({ ...r, price: null });
  }
  const active = rows.filter(row => row.maps > 0);
  const unused = rows.filter(r => r.name && !r.maps && !counts.has(r.name) && r.price != null);
  const charged = active.reduce((n, r) => n + r.maps, 0);
  const over = charged > mapCount;
  const invalid = over || new Set(rows.map(r => r.name)).size !== rows.length ||
    rows.some(r => !Object.hasOwn(CHISEL_TYPES, r.name) || !Number.isSafeInteger(r.maps) || r.maps < 0);
  const incomplete = invalid || active.some(r => r.price == null || !Number.isFinite(r.price) || r.price < 0 || r.price > 1e9);
  const single = active.length === 1 && charged === mapCount ? active[0] : undefined;
  const counted = !single && active.length ? active.map(({name, maps, price}) =>
    ({name, maps, price, split: settings.advSplitPrice > 0})) : undefined;
  const name = legacy ? settings.chiselType : single?.name ?? '';
  const price = legacy ? settings.chiselPrice : single?.price ?? 0;
  const spend = legacy ? (name && price > 0 ? price * mapCount : 0)
    : invalid ? 0 : active.reduce((sum,r) => sum + r.maps * (r.price ?? 0), 0);
  const missing = unused.map(r => r.name).join(', ');
  const all = detected.length === 1 && detected[0].maps === maps.length ? detected[0].name : null;
  const observed = all ? all + ' on all ' + maps.length + ' maps' :
    detected.map(r => r.name + ' on ' + r.maps + ' of ' + maps.length + ' maps').join(', ');
  const warning = unused.length && maps.length ? {
    title: missing + ' not detected yet',
    detail: observed || 'No chisel detected in ' + maps.length + ' maps',
    summary: 'No ' + missing + ' detected in ' + maps.length + ' maps. ' +
      (unused.length === 1 ? 'Your ' + unused[0].price + 'c price is saved and adds nothing to this run.' : 'These saved prices add nothing to this run.'),
    share: 'You priced ' + unused.map(r => r.name + ' at ' + r.price + 'c').join(', ') +
      (observed ? ', but Ledger detected ' + observed + '.' : ', but Ledger detected no chisels in ' + maps.length + ' maps.') +
      (all && single?.name === all ? ' Only ' + all + ' is included in your costs.' : ' Unused prices are excluded from your costs.'),
  } : null;
  return {legacy, rows, active, counted, name, price, spend, invalid, incomplete, charged, over, warning, detected};
}
