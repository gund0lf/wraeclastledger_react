import { Alert, Badge, Button, Group, Stack, Text } from '@mantine/core';
import type { ImportPreview } from '../utils/importPreview';
import { fixedDeliriumPercentage } from '../../../shared/deliriumOrbs';
import { chiselItemName, deliOrbItemName } from '../utils/itemIcons';
import { getManifest } from '../utils/gameData';
import { IconSitemap, IconArrowRight } from '@tabler/icons-react';
import { COLOR, FONT } from '../utils/uiTokens';
import { SetupHistoryPreview } from './SetupHistoryPreview';
import { PoeItemIcon } from './ui/PoeItemIcon';
import { RegexLine } from './ui/RegexLine';
import { SectionLabel } from './ui/SectionLabel';

export function StrategyImportPreview({ data: p, divinePrice, panelDivinePrice, onDivinePrice, onLoad }: {
  data: ImportPreview; divinePrice: number; panelDivinePrice: number;
  onDivinePrice: (value: number) => void; onLoad: () => void;
}) {
  const h = p.history;
  const threads = getManifest().leagueRules?.[p.league ?? '']?.threadSlots;
  const fixedPercent = fixedDeliriumPercentage(p.league, p.delirium?.countPerMap ?? null);
  const stats = ((threads || h || p.atlasDrops != null) && <Group gap={12} wrap="wrap">
      {([[threads ? 'Atlas Drops' : 'Quantity', threads ? p.atlasDrops : h?.quantity], ['Rarity', h?.rarity], ['Pack size', h?.packSize], ['Currency', h?.currency]] as const).map(([label, value]) =>
        value == null && label !== 'Atlas Drops' ? null : <Text size="xs" key={label} c={COLOR.textDim}>{label} <b style={{color:COLOR.textSoft}}>{value == null ? '—' : value.toLocaleString('en', {maximumFractionDigits:1}) + '%'}</b></Text>)}
      {h?.multiplier != null && <Text size="xs" c={COLOR.textDim}>Multiplier <b style={{color:COLOR.textSoft}}>{h.multiplier.toFixed(2)}×</b></Text>}
      {h?.atlasPoints != null && <Text size="xs" c={COLOR.textDim}>Atlas {h.atlasPoints}/{h.atlasPointsMax ?? '?'}</Text>}
    </Group>);
  return <Stack gap="xs">
    {p.operationError && <Alert color="red" variant="light" p="xs" title="Invalid strategy operation marker">
      <Text size="xs">This export contains incomplete, malformed, or competing update/evidence markers.
        It can be inspected, but its build cannot be loaded as a normal strategy.</Text></Alert>}

    <Stack gap={10} style={{background:COLOR.bgRaised,border:'1px solid '+COLOR.borderSoft,borderRadius:7,padding:'14px 16px',overflowWrap:'anywhere'}}>
      <Group justify="space-between" align="center" gap={6}>
        <div style={{minWidth:0}}>
          <Text fw={650} style={{color:COLOR.white,fontSize:FONT.xl}}>{p.title || 'Imported setup'}</Text>
          <Text size="xs" c={COLOR.textDim}>{[p.league,p.mapType,p.isGroupPlay ? (p.groupSize ? p.groupSize + ' players' : 'Group') : null].filter(Boolean).join(' · ')}</Text>
        </div>
        {p.atlasTreeUrl && <Group gap={5} c={COLOR.textSoft}><IconSitemap size={15}/><Text size="xs">Atlas tree included</Text></Group>}
      </Group>
      <Group gap={6} wrap="wrap">
      {(p.chiselTypes ?? (p.chisel ? [p.chisel] : [])).map(name =>
        <Badge key={name} variant="light" color="yellow" size="md" tt="none" title={chiselItemName(name) ?? name}
          leftSection={<PoeItemIcon name={chiselItemName(name)} size={14} category="chisel" />}>{name}</Badge>)}
      {p.delirium && <Badge variant="light" color="grape" leftSection={<PoeItemIcon name={deliOrbItemName(p.delirium.type)} size={14} category="orb" />}>
        {p.delirium.countPerMap ?? '?'}x {p.delirium.type}{fixedPercent !== null ? ` (${fixedPercent}%)` : ''}</Badge>}
      {p.astrolabe && <Badge variant="light" color="teal" leftSection={<PoeItemIcon name={p.astrolabe} size={14} category="astrolabe" />}>{p.astrolabe}</Badge>}
    </Group>
    {p.covens?.threads?.length ? <Text size="xs">Threads · {p.covens.threads.map(t=>
      (getManifest().threads?.find(item=>item.id===t.id)?.name ?? t.id) + (t.paused ? ' (paused)' : '')).join(', ')}</Text> : null}
    {p.covens?.ember && <Text size="xs">Ember · {getManifest().embers?.find(item=>item.id===p.covens?.ember)?.name ?? p.covens.ember}</Text>}
    {p.covens?.primary_enchant && p.covens.primary_enchant!=='none' && <Text size="xs">Map enchant · {p.covens.primary_enchant==='divine-vessel'?'Divine Vessel':'Royal Visage'}</Text>}
    {p.deliriumOrbTypes?.length ? <Text size="xs">Delirium Orb types · {p.deliriumOrbTypes.join(', ')}</Text> : null}
    {p.observedDelirium && <Text size="xs" c="dimmed">
      Observed Delirium · {p.observedDelirium.levelCounts.map(level => `${level.percentage}% × ${level.count}`).join(', ')}
      {p.observedDelirium.rewardCounts.length > 0 && ` · ${p.observedDelirium.rewardCounts.map(reward => `${reward.name} × ${reward.count}`).join(', ')}`}
    </Text>}
    {p.delirium && fixedPercent === null && !p.observedDelirium &&
      <Text size="xs" c="dimmed">Map Delirium percentage unrecorded.</Text>}
    {p.scarabs.length > 0 && <div><SectionLabel style={{color:COLOR.textDim}} mb={4}>Scarabs</SectionLabel><Group gap={4} wrap="wrap">
      {p.scarabs.map((name, i) => <Badge key={`${i}:${name}`} variant="light" color="orange"
        leftSection={<PoeItemIcon name={name} size={14} category="scarab" />}>{name}{h?.scarabPrices[i] != null ? ` (${h.scarabPrices[i]}c)` : ''}</Badge>)}
    </Group></div>}
    {p.notes && <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 4, padding: '6px 8px', borderLeft: '2px solid rgba(255,255,255,0.15)' }}>
      <SectionLabel style={{color:COLOR.textDim}} mb={2}>Notes from author</SectionLabel><Text size="xs" style={{ color: COLOR.textDim, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{p.notes}</Text></div>}

    {(p.runRegex || p.slamRegex) && <Stack gap={5} pt={9} style={{borderTop:'1px solid '+COLOR.borderSoft}}>
      {p.runRegex && <RegexLine value={p.runRegex} badge="Run" badgeColor="green" c={COLOR.textSoft} />}
      {p.slamRegex && <RegexLine value={p.slamRegex} badge="Slam" badgeColor="orange" c={COLOR.textSoft} />}
    </Stack>}
    </Stack>
    {p.excludedDrops.length > 0 && <div><SectionLabel style={{color:COLOR.textDim}} mb={2}>Excluded drops ({p.excludedDrops.length})</SectionLabel>
      <Text size="xs" c="dimmed">{p.excludedDrops.map((d) => `${d.name} (${d.value.toFixed(0)}c)`).join(', ')}</Text></div>}
    {p.gemInfo && <Group gap={4}><Text size="xs" c="dimmed">Gem leveling:</Text>
      <Text size="xs">{p.gemInfo.count} gems · buy {p.gemInfo.buy}c · sell {p.gemInfo.sell}c ·</Text>
      <Text size="xs" fw={600} c={p.gemInfo.net >= 0 ? 'teal' : 'red'}>{p.gemInfo.net >= 0 ? '+' : ''}{p.gemInfo.net}c net</Text></Group>}

    {h ? <SetupHistoryPreview history={h} approximateTotals={p.approximateTotals} divinePrice={divinePrice}
      panelDivinePrice={panelDivinePrice} onDivinePrice={onDivinePrice} stats={stats} /> :
      <>{stats}<Text size="xs" c={COLOR.textDim}>This code includes the setup only. No run results were shared.</Text></>}
    <Group justify="space-between" align="center" gap="sm" mt={4} pt={13} style={{borderTop:'1px solid '+COLOR.borderSoft}}>
      <Text size="xs" c={COLOR.textDim} style={{flex:'1 1 218px'}}>Starts a fresh session. Enter your own prices in Investment.</Text>
      <Button size="xs" rightSection={<IconArrowRight size={14}/>} disabled={p.operationError !== null} onClick={onLoad}>Load Build Settings</Button>
    </Group>
  </Stack>;
}
