import { Anchor, Button, NumberInput, Select, type SelectProps, Stack, Text } from '@mantine/core';
import { Fragment, useEffect, useState } from 'react';
import type { SessionSettings } from '../types';
import { getManifest, preserveHistoricalSelection } from '../utils/gameData';
import { getDeviceMarketPrice } from '../utils/itemIcons';
import { enchantInvestment, enchantSetup, isEmber, knownEnchants } from '../utils/mapEnchants';
import { deviceInvestment } from '../utils/profit';
import { PoeItemIcon } from './ui/PoeItemIcon';
import { SectionLabel } from './ui/SectionLabel';

const formatPrice = new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format;
type MarketType = 'Thread' | 'AllflameEmber' | 'Fragment';

function DeviceSelect(props: SelectProps) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const selected = (props.data as { value: string; label: string }[]).find(item => item.value === props.value);
  return <Select {...props} searchable searchValue={open ? search : selected?.label ?? ''}
    onSearchChange={setSearch} onDropdownOpen={() => { setSearch(''); setOpen(true); }}
    onDropdownClose={() => setOpen(false)} />;
}

function MarketPrice({ league, name, type, apply }: {
  league: string; name: string; type: MarketType; apply: (price: number) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [quote, setQuote] = useState<number | null>();
  useEffect(() => {
    let current = true;
    void getDeviceMarketPrice(league, name, type, attempt > 0)
      .then(price => { if (current) setQuote(price ?? null); })
      .catch(() => { if (current) setQuote(null); });
    return () => { current = false; };
  }, [league, name, type, attempt]);
  if (quote === undefined) return null;
  return <Text component="div" size="xs" c="dimmed" className="device-market">
    {quote === null ? <>Price unavailable · <Anchor component="button" type="button" size="xs"
      aria-label={'Retry market price for ' + name} onClick={() => { setQuote(undefined); setAttempt(attempt + 1); }}>Retry</Anchor></>
      : <Anchor component="button" type="button" size="xs" title={'Use market price for ' + name}
        onClick={() => apply(quote)}>Market {quote.toFixed(2)}c</Anchor>}
  </Text>;
}

export function DeviceInvestmentInputs({ settings, maps = [], league, historical, readOnly, rules, update }: {
  maps?: readonly { rawText?: string }[];
  settings: SessionSettings; league: string; historical: boolean; readOnly: boolean;
  rules: { threadSlots: number; threadCap: number };
  update: <K extends keyof SessionSettings>(key: K, value: SessionSettings[K]) => void;
}) {
  const slots = Array.from({ length: rules.threadSlots }, (_, i) =>
    settings.threadSlots?.[i] ?? { name: '', count: 1, price: 0 });
  const setup = enchantSetup(settings);
  const investment = enchantInvestment(settings, maps, maps.length);
  const manifest = getManifest();
  const options = (items: typeof manifest.threads, selected: string, trim: RegExp) => [
    { value: '', label: 'None' },
    ...preserveHistoricalSelection((items ?? []).filter(item => item.status === 'active' || item.status === 'reworked')
      .map(item => ({ value: item.name, label: item.name.replace(trim, '') })), selected),
  ];
  const changeSlot = (index: number, patch: Partial<typeof slots[number]>) =>
    update('threadSlots', slots.map((slot, i) => i === index ? { ...slot, ...patch } : slot));
  const costs = deviceInvestment(settings);
  const priced = !costs.activeSlots.some(slot => slot?.name && slot.count > 0 && !slot.price) && !investment.incomplete;
  const market = !historical && !readOnly;
  const label = (value: string) => <Text size="xs" c="dimmed">{value}</Text>;
  const total = (value: number | undefined) => <Text size="xs" className="device-total">{value ? formatPrice(value) + 'c' : '—'}</Text>;
  const unitPrice = (name: string, value: number, disabled: boolean, apply: (price: number) => void) =>
    <NumberInput aria-label={name + ' price each in chaos'} size="xs" hideControls min={0} suffix="c"
      disabled={disabled} value={value || ''} placeholder="—" onChange={v => apply(Math.max(0, Number(v) || 0))} />;
  const choices = [...knownEnchants.map(name => ({ value: name, label: name })),
    ...options(manifest.embers, '', /^Allflame Ember of /).filter(item => item.value)];
  const rows = investment.rows;
  const available = (current: string) => choices.filter(item => item.value === current || !rows.some(row =>
    row.name === item.value || isEmber(row.name) && row.name !== current && isEmber(item.value)));
  const setValue = (name: string, patch: { maps?: number; price?: number }) =>
    update('mapEnchants', { ...setup, values: { ...setup.values, [name]: { ...setup.values[name], ...patch } } });
  const rowNames = [setup.primary, ...rows.filter(row => row.name !== setup.primary).map(row => row.name)];
  return <Stack gap={5} className="device-investment">
    <SectionLabel>Map device · Threads</SectionLabel>
    {costs.oneType && <Text size="xs" c="dimmed">Unwavering Vision · one Thread type{costs.atlasGrant > 0 && ` · +${costs.atlasGrant} ${slots[0].name.replace(/ Thread$/, '')} Threads from Atlas`}</Text>}
    <div className="device-grid">
      {label('Thread')}{label('Qty')}{label('Price')}{label('Total')}
      {slots.map((slot, i) => {
        const lockedByTree = costs.oneType && i > 0;
        const paused = lockedByTree || slot.paused === true;
        const disabled = readOnly || lockedByTree;
        const id = 'Thread ' + (i + 1);
        return <Fragment key={i}>
          <DeviceSelect aria-label={id} size="xs" disabled={disabled} value={slot.name}
            leftSection={slot.name && <PoeItemIcon name={slot.name} category="thread" size={14} />} leftSectionWidth={22} rightSectionWidth={16}
            data={options(manifest.threads, slot.name, / Thread$/)} allowDeselect={false}
            onChange={name => changeSlot(i, { name: name || '', count: 1, price: 0, paused: undefined, granted: undefined })} />
          <NumberInput aria-label={id + ' count'} size="xs" hideControls allowDecimal={false} min={0} max={rules.threadCap}
            value={slot.name ? slot.count : ''} placeholder="—" disabled={disabled || !slot.name}
            onChange={v => changeSlot(i, { count: Math.max(0, Math.min(rules.threadCap, Number(v) || 0)) })} />
          {unitPrice(id, slot.price, disabled || !slot.name, price => changeSlot(i, { price }))}
          {total(!paused && slot.name ? slot.count * slot.price : undefined)}
          {market && slot.name && !paused && <MarketPrice key={league + slot.name} name={slot.name} league={league}
            type="Thread" apply={price => changeSlot(i, { price })} />}
        </Fragment>;
      })}
      </div>
    <SectionLabel>Map enchantment</SectionLabel>
    <div className="device-grid">
      {label('Enchant')}{label(rows.some(row => row.manual || row.used !== investment.totalMaps) ? 'Maps' : '')}{label('Price each')}{label('Run total')}
      {rowNames.map((name, index) => {
        const row = rows.find(entry => entry.name === name);
        const primary = index === 0;
        const detected = !!row?.detected;
        const selectable = primary || !detected && setup.additional.includes(name);
        return <Fragment key={name}>
          {selectable ? <DeviceSelect aria-label={primary ? 'Map enchantment' : 'Additional enchant'} size="xs"
            leftSection={name && <PoeItemIcon name={name} size={16} category={isEmber(name) ? 'ember' : 'orb'} />}
            data={[...(primary ? [{ value: '', label: 'None' }] : []), ...available(name)]}
            allowDeselect={false} disabled={readOnly} value={name} onChange={selected => {
              if (primary) update('mapEnchants', { ...setup, primary: selected || '' });
              else update('mapEnchants', { ...setup, additional: setup.additional.map(item => item === name ? selected || item : item) });
            }} /> : <Text className="device-observed-enchant" size="xs"><PoeItemIcon name={name} size={16} category="orb" /> {name}</Text>}
          {row?.manual ? <NumberInput aria-label={name+' maps'} size="xs" hideControls min={0}
            max={maps.length || undefined} allowDecimal={false} disabled={readOnly} placeholder="—"
            value={setup.values[name]?.maps ?? ''} onChange={v => setValue(name,{ maps: typeof v === 'number' ? v : undefined })} />
            : label(row && row.used !== investment.totalMaps ? row.used+'/'+investment.totalMaps : '')}
          <NumberInput size="xs" hideControls aria-label={(name || 'Enchant')+' price each in chaos'} min={0}
            disabled={readOnly || !row} suffix="c" placeholder="—" value={row?.price ?? ''}
            onChange={v => setValue(name,{ price: typeof v === 'number' ? v : undefined })} />
          {label(row?.total != null && investment.totalMaps ? formatPrice(row.total)+'c' : '—')}
          {row?.absent && <Text className="device-market" size="xs" c="yellow">No copied map shows {name}.</Text>}
          {market && name && <MarketPrice league={league} type={isEmber(name) ? 'AllflameEmber' : 'Fragment'} name={name} apply={price => setValue(name,{price})} />}
          {!primary && setup.additional.includes(name) && <Anchor className="device-market" component="button" type="button" size="xs"
            disabled={readOnly} onClick={() => update('mapEnchants', { ...setup, additional: setup.additional.filter(item => item !== name) })}>Remove {name}</Anchor>}
        </Fragment>;
      })}
    </div>
    {!readOnly && setup.primary && available('').length > 0 && <Button size="compact-xs" variant="subtle" style={{alignSelf:'flex-start'}}
      onClick={() => update('mapEnchants',{ ...setup, additional:[...setup.additional,available('')[0].value] })}>+ Add enchant</Button>}
    <Text size="xs" fw={600} className="device-summary">
      {costs.paid} {costs.paid === 1 ? 'Thread' : 'Threads'}{costs.effective > costs.paid && ` (+${costs.effective - costs.paid} free)`}
      {' · '}{priced ? formatPrice(costs.threadCost + (investment.totalMaps ? investment.total / investment.totalMaps : rows[0]?.price ?? 0)) + 'c per map' : 'Cost incomplete'}
      {costs.paid > 0 && costs.saveChance > 0 && ` (${costs.saveChance}% chance to save Threads)`}
    </Text>
  </Stack>;
}
