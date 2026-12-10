import { Group, NumberInput, Stack, Text } from '@mantine/core';
import { COLOR, FONT } from '../utils/uiTokens';
import type { SetupHistory } from '../../../shared/strategySetupCode';
import { formatActiveTime } from '../utils/timeEstimate';

const chaos = (value: number | null): string => value === null ? '–' : `${value.toFixed(1)}c`;
const historical = (value: number | null, divines: number | null): string =>
  value !== null ? chaos(value) : divines !== null ? `${divines.toFixed(3)}d` : '–';

export function SetupHistoryPreview({ history: h, approximateTotals, divinePrice, panelDivinePrice, onDivinePrice, stats }: {
  history: SetupHistory;
  stats: React.ReactNode;
  approximateTotals?: { totalInvest: boolean; netProfit: boolean };
  divinePrice: number;
  panelDivinePrice: number;
  onDivinePrice: (value: number) => void;
}) {
  const netNow = h.netProfit !== null && divinePrice > 0 ? h.netProfit / divinePrice : null;
  const perMapNow = netNow !== null && h.maps !== null && h.maps > 0 ? netNow / h.maps : null;
  const investPrefix = approximateTotals?.totalInvest && h.totalInvest !== null ? '\u2248' : '';
  const netPrefix = approximateTotals?.netProfit && h.netProfit !== null ? '\u2248' : '';
  return <Stack gap={10} pt={4}>
    <Group justify="space-between" align="center" gap={6}>
      <Group gap={8} align="baseline">
        <Text size="sm" fw={600}>Recorded results</Text>
        <Text size="xs" c={COLOR.textDim}>{[h.maps != null && h.maps + (h.maps === 1 ? ' map' : ' maps'), h.runs != null && h.runs + (h.runs === 1 ? ' run' : ' runs')].filter(Boolean).join(' · ')}</Text>
      </Group>
      {h.netPerMapDivines != null && <Text fw={700} size="md" c={h.netPerMapDivines >= 0 ? COLOR.wealthProfit : COLOR.loss}>{h.netPerMapDivines.toFixed(3)}d <Text span c={COLOR.textDim} fw={400} size="xs">/ map</Text></Text>}
    </Group>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(98px,1fr))',gap:6,fontVariantNumeric:'tabular-nums'}}>
      {[
        ['Cost / map',chaos(h.costPerMap)],
        ['Investment',investPrefix + historical(h.totalInvest,h.historicalInvestDivines)],
        ['Net profit',netPrefix + historical(h.netProfit,h.historicalNetDivines)],
        ['Divine price',h.divinePrice !== null ? chaos(h.divinePrice) : h.runs !== null && h.runs > 1 ? 'Varied / unrecorded' : '–'],
        ['Time',h.timedMaps !== 0 && h.minutes !== null ? formatActiveTime(h.minutes*60_000) : '–']
      ].map(([label,value])=><div key={label} style={{background:COLOR.bgRaised,borderRadius:5,padding:'8px 10px',overflowWrap:'anywhere'}}>
        <Text size="xs" c={COLOR.textDim}>{label}</Text>
        <Text fw={600} size="sm" c={label==='Net profit' && value!=='–' ? ((h.netProfit ?? h.historicalNetDivines ?? 0) >= 0 ? COLOR.profit : COLOR.loss) : COLOR.text}>{value}</Text>
        {label==='Time' && h.timedMaps !== null && h.timedMaps !== h.maps && <Text size="xs" c="dimmed">{h.timedMaps} timed maps</Text>}
      </div>)}
    </div>
    {(investPrefix || netPrefix) && <Text size="xs" c={COLOR.textDim}>Totals converted from rounded Discord Divine amounts are approximate.</Text>}
    {stats}
    <details>
      <summary style={{cursor:'pointer',color:COLOR.accent,fontSize:FONT.body}}>Compare at your Divine price</summary>
      <Stack gap={7} mt={8}>

    <Group gap="xs" align="flex-end">
      <NumberInput label="Current divine price" value={divinePrice} onChange={(v) => onDivinePrice(Number(v))}
        min={0} suffix="c" size="xs" w={140} />
      <Text size="xs" c="dimmed" mb={4}>Your panel: {panelDivinePrice}c</Text>
    </Group>
    <Group gap="lg" wrap="wrap">
      <Stack gap={0}><Text size="xs" c="dimmed">Net profit in divs now</Text><Text size="lg" fw={800}
        c={(netNow ?? 0) >= 0 ? 'green' : 'red'}>{netNow === null ? 'Unavailable' : `${netPrefix}${netNow >= 0 ? '+' : ''}${netNow.toFixed(2)}d`}</Text></Stack>
      <Stack gap={0}><Text size="xs" c="dimmed">Div/map now</Text><Text size="lg" fw={800}
        c={(perMapNow ?? 0) >= 0 ? 'teal' : 'red'}>{perMapNow === null ? 'Unavailable' : `${netPrefix}${perMapNow.toFixed(3)}d`}</Text></Stack>
      <Stack gap={0}><Text size="xs" c="dimmed">Originally</Text><Text size="sm" c="dimmed">
        {h.netPerMapDivines === null ? '–' : `${h.netPerMapDivines.toFixed(3)}d/map`}
        {h.divinePrice !== null ? ` at ${h.divinePrice}c div` : ''}</Text></Stack>
    </Group>
        <Text size="xs" c={COLOR.textDim}>{h.netProfit === null ? "The recorded Chaos total is unavailable for comparison." : "This changes the Divine equivalent only. Recorded Chaos totals stay the same."}</Text>
      </Stack>
    </details>
  </Stack>;
}
