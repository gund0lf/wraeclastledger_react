import { Anchor, Button, NumberInput, Select, type SelectProps, Stack, Text, Group, Tooltip } from '@mantine/core';
import { Fragment, useState } from 'react';
import type { SessionSettings } from '../types';
import { getManifest, preserveHistoricalSelection } from '../utils/gameData';
import { InvestmentMarketButton } from './InvestmentMarketButton';
import { enchantDescriptions } from '../utils/enchantDescriptions';
import { enchantInvestment, enchantSetup, isEmber, knownEnchants } from '../utils/mapEnchants';
import { deviceInvestment } from '../utils/profit';
import { PoeItemIcon } from './ui/PoeItemIcon';
import { SectionLabel } from './ui/SectionLabel';

const formatPrice = new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format;
function DeviceSelect(props: SelectProps) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const selected = (props.data as { value: string; label: string }[]).find(item => item.value === props.value);
  const field = <Select {...props} searchable searchValue={open ? search : selected?.label ?? ''}
    onSearchChange={setSearch} onDropdownOpen={() => { setSearch(''); setOpen(true); }}
    onDropdownClose={() => setOpen(false)} />;
  if (!selected || !isEmber(selected.value)) return field;
  return <div className="device-ember-picker" data-open={open}>
    {field}
    <Text size="xs" aria-hidden="true" className="device-ember-picker-label">{selected.label}</Text>
  </div>;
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
  const options = (items: typeof manifest.threads, selected: string, trim?: RegExp) => [
    { value: '', label: 'None' },
    ...preserveHistoricalSelection((items ?? []).filter(item => item.status === 'active' || item.status === 'reworked')
      .map(item => ({ value: item.name, label: trim ? item.name.replace(trim, '') : item.name })), selected),
  ];
  const changeSlot = (index: number, patch: Partial<typeof slots[number]>) =>
    update('threadSlots', slots.map((slot, i) => i === index ? { ...slot, ...patch } : slot));
  const costs = deviceInvestment(settings);
  const priced = !costs.activeSlots.some(slot => slot?.name && slot.count > 0 && !slot.price && !slot.free) && !investment.incomplete;
  const market = !historical && !readOnly;
  const label = (value: string) => <Text size="xs" c="dimmed">{value}</Text>;
  const total = (value: number | undefined) => <Text size="xs" className="device-total">{value ? formatPrice(value) + 'c' : '—'}</Text>;
  const choices = [...knownEnchants.map(name => ({ value: name, label: name })),
    ...options(manifest.embers, '').filter(item => item.value)];
  const rows = investment.rows;
  const available = (current: string) => choices.filter(item => item.value === current || !rows.some(row =>
    row.name === item.value));
  const setValue = (name: string, patch: { maps?: number; price?: number }) =>
    update('mapEnchants', { ...setup, values: { ...setup.values, [name]: { ...setup.values[name], ...patch } } });
  const pickPrimary = (selected: string) => update('mapEnchants', {
    ...setup, primary: selected, explicitNone: selected === '',
    additional: setup.additional.filter(item => item !== selected),
  });
  const primaryChoices = [{value:'', label:'None'}, ...choices];
  const rowNames = rows.map(row => row.name);
  if (investment.primary) {
    const index = rowNames.indexOf(investment.primary);
    if (index >= 0) rowNames.splice(index, 1);
    rowNames.unshift(investment.primary);
  } else rowNames.unshift('');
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
            onChange={name => changeSlot(i, { name: name || '', count: 1, price: 0, free: undefined, paused: undefined, granted: undefined })} />
          <NumberInput aria-label={id + ' count'} size="xs" hideControls allowDecimal={false} min={0} max={rules.threadCap}
            value={slot.name ? slot.count : ''} placeholder="—" disabled={disabled || !slot.name}
            onChange={v => changeSlot(i, { count: Math.max(0, Math.min(rules.threadCap, Number(v) || 0)) })} />
          <NumberInput aria-label={id + ' price each in chaos'} size="xs" hideControls min={0} suffix="c"
            disabled={disabled || !slot.name} value={slot.free ? 0 : slot.price || ''} placeholder="—"
            onChange={v => changeSlot(i, {price: typeof v === 'number' ? v : 0, free: v === 0 || undefined})}/>
          {total(!paused && slot.name ? slot.count * slot.price : undefined)}
        </Fragment>;
      })}
      </div>
    <SectionLabel>Map enchantment</SectionLabel>
    <div className="device-grid">
      {label('Enchant')}{label(rows.some(row => row.manual || row.used !== investment.totalMaps) ? 'Maps' : '')}{label('Price each')}{label('Run total')}
      {rowNames.map(name => {
        const row = rows.find(entry => entry.name === name);
        const primary = name === investment.primary;
        const detected = !!row?.detected;
        const selectable = primary || !detected && setup.additional.includes(name);
        return <Fragment key={name}>
          {selectable ? <DeviceSelect aria-label={primary ? 'Map enchantment' : 'Additional enchant'} size="xs"
            leftSection={name && <PoeItemIcon name={name} size={16} category={isEmber(name) ? 'ember' : 'orb'} />}
            data={primary ? primaryChoices : available(name)}
            renderOption={({option}) => <Tooltip disabled={!enchantDescriptions[option.value]} multiline w={300} label={enchantDescriptions[option.value]}><span>{option.label}</span></Tooltip>}
            allowDeselect={false} disabled={readOnly} value={name} onOptionSubmit={selected => {
              if (primary) pickPrimary(selected);
              else update('mapEnchants', { ...setup, additional: setup.additional.map(item => item === name ? selected || item : item) });
            }} /> : <Text className="device-observed-enchant" size="xs"><PoeItemIcon name={name} size={16} category={isEmber(name) ? 'ember' : 'orb'} /> {name}</Text>}
          {row?.manual ? <NumberInput aria-label={name+' maps'} size="xs" hideControls min={0}
            max={maps.length || undefined} allowDecimal={false} disabled={readOnly} placeholder="—"
            value={setup.values[name]?.maps ?? ''} onChange={v => setValue(name,{ maps: typeof v === 'number' ? v : undefined })} />
            : label(row && row.used !== investment.totalMaps ? row.used+'/'+investment.totalMaps : '')}
          <NumberInput size="xs" hideControls aria-label={(name || 'Enchant')+' price each in chaos'} min={0}
            disabled={readOnly || !row} suffix="c" placeholder="—" value={row?.price ?? ''}
            onChange={v => setValue(name,{ price: typeof v === 'number' ? v : undefined })} />
          {label(row?.total != null && investment.totalMaps ? formatPrice(row.total)+'c' : '—')}
          {row?.absent && <Text className="device-market" size="xs" c="yellow">No copied map shows {name}.</Text>}
          {!primary && setup.additional.includes(name) && <Anchor className="device-market" component="button" type="button" size="xs"
            disabled={readOnly} onClick={() => update('mapEnchants', { ...setup, additional: setup.additional.filter(item => item !== name) })}>Remove {name}</Anchor>}
        </Fragment>;
      })}
    </div>
    {!readOnly && available('').length > 0 && <Button size="compact-xs" variant="subtle" style={{alignSelf:'flex-start'}}
      onClick={() => update('mapEnchants', rows.length ? { ...setup, additional:[...setup.additional,available('')[0].value] }
        : { ...setup, primary:available('')[0].value, explicitNone:false })}>+ Add enchant</Button>}
    <Group justify="space-between" className="device-summary" gap={4}>
      {market && <InvestmentMarketButton league={league} />}
      <Text size="xs" fw={600} ml="auto" ta="right">
      {costs.paid} {costs.paid === 1 ? 'Thread' : 'Threads'}{costs.effective > costs.paid && ` (+${costs.effective - costs.paid} free)`}
      {' · '}{priced ? formatPrice(costs.threadCost + (investment.totalMaps ? investment.total / investment.totalMaps : rows[0]?.price ?? 0)) + 'c per map' : 'Cost incomplete'}
      {costs.paid > 0 && costs.saveChance > 0 && ` (${costs.saveChance}% chance to save Threads)`}
      </Text>
    </Group>
  </Stack>;
}
