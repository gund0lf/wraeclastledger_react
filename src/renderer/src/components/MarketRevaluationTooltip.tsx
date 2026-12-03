import { Tooltip } from '@mantine/core';
import { useMemo } from 'react';
import { useSessionKeys } from '../store/useSessionStore';
import { formatChaosValue, lootCurrencyPresentation, type LootCurrencyMode } from '../utils/currencyDisplay';
import { marketRevaluationBreakdown, type DiffRow } from '../utils/lootUtils';
import { COLOR, FONT } from '../utils/uiTokens';
import './MarketRevaluationTooltip.css';

interface Props {
  value: number;
  rows: DiffRow[];
  divinePrice: number | null;
  mode: LootCurrencyMode;
}

function ChangeAmount({ value }: { value: number }) {
  const color = value > 0 ? COLOR.profit : value < 0 ? COLOR.loss : COLOR.text;
  return <td style={{ color }}>{formatChaosValue(value, true, 2)}</td>;
}

function unitPrice(total: number, quantity: number) {
  return quantity > 0 ? formatChaosValue(total / quantity, false, 2) : '—';
}

const importTime = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function MarketRevaluationTooltip({ value, rows, divinePrice, mode }: Props) {
  const { csvSources } = useSessionKeys('csvSources');
  const { items, otherCount, otherChange } = useMemo(() => marketRevaluationBreakdown(rows), [rows]);
  const amounts = lootCurrencyPresentation(value, divinePrice, mode, { sign: true });
  const label = (
    <div className="market-revaluation" style={{ color: COLOR.text, fontSize: FONT.md }}>
      <div className="market-revaluation-heading">
        <strong>Market revaluation</strong>
        <strong style={{ fontSize: FONT.stat }}>{amounts.chaos}</strong>
      </div>
      {amounts.divine && <div style={{ textAlign: 'right', color: COLOR.textDim, fontSize: FONT.body }}>
        {amounts.divine} at {divinePrice}c per Divine
      </div>}
      <div className="market-revaluation-description">Price changes on items already in your baseline are excluded from farm profit.</div>
      {items.length > 0 && <table style={{ fontSize: FONT.body }}>
        <thead style={{ color: COLOR.textDim }}><tr>
          <th>Item</th><th>Baseline qty</th><th>Price each</th><th>Value change</th>
        </tr></thead>
        <tbody>
          {items.map(({ row, change }) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td style={{ color: COLOR.textDim }}>{row.baseQty}</td>
              <td>{unitPrice(row.baseTotal, row.baseQty)} → {unitPrice(row.currTotal, row.currQty)}</td>
              <ChangeAmount value={change} />
            </tr>
          ))}
        </tbody>
        {otherCount > 0 && <tfoot><tr>
          <td colSpan={3} style={{ color: COLOR.textDim }}>{otherCount} other {otherCount === 1 ? 'item' : 'items'} combined</td>
          <ChangeAmount value={otherChange} />
        </tr></tfoot>}
      </table>}
      {(csvSources.baseline?.importedAt || csvSources.current?.importedAt) &&
        <div className="market-revaluation-imports" style={{ color: COLOR.textDim, fontSize: FONT.body }}>
          {csvSources.baseline?.importedAt && <div>Baseline imported {importTime.format(new Date(csvSources.baseline.importedAt))}</div>}
          {csvSources.current?.importedAt && <div>Return imported {importTime.format(new Date(csvSources.current.importedAt))}</div>}
        </div>}
    </div>
  );
  return <Tooltip label={label} multiline withArrow position="bottom-end"
    events={{ hover: true, focus: true, touch: false }}
    w={items.length ? 460 : 310} maw="calc(100vw - 20px)" py={12} px={14}>
    <span tabIndex={0} style={{ fontSize: FONT.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums', cursor: 'help' }}>
      {amounts.primary}
    </span>
  </Tooltip>;
}
