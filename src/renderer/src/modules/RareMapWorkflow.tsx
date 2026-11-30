import { useMemo, useState } from 'react';
import { Button, CopyButton, Group, SegmentedControl, Stack, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { rareMapChoices, rareMapSearches } from '../utils/rareMapSearch';
import { FONT } from '../utils/uiTokens';

const rewardGroups = [
  ['currency', 'Currency'], ['maps', 'Maps'], ['threads', 'Threads'],
  ['pack', 'Pack Size'], ['rarity', 'Rarity'],
] as const;

function rewardGroup({ affix }: typeof rareMapChoices[number]) {
  const rewards = affix.rewards;
  return rewardGroups.find(([key]) => key === 'pack' ? rewards.pack >= 20 : !!rewards[key])!;
}

function CopySearch({ label, help, query }: { label: string; help: string; query: string }) {
  return (
    <CopyButton value={query}>
      {({ copy, copied }) => (
        <Tooltip label={help} events={{ hover: true, focus: true, touch: true }}>
          <Button size="xs" variant="light" leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
            onClick={copy}>{label}</Button>
        </Tooltip>
      )}
    </CopyButton>
  );
}

export function RareMapWorkflow() {
  const [side, setSide] = useState('Prefix');
  const [selected, setSelected] = useState<string[]>([]);
  const { count, rolling, keepers } = useMemo(() => rareMapSearches(side, selected), [side, selected]);
  const choices = rareMapChoices.filter(row => row.affix.side === side);
  const toggle = (id: string) => setSelected(previous =>
    previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id]);
  return (
    <Stack gap="sm" className="regex-builder-section-content" aria-label="Rare map workflow">
      <SegmentedControl size="xs" value={side} onChange={setSide} aria-label="Affix side" style={{ alignSelf: 'flex-start' }}
        data={[{ value: 'Prefix', label: 'Prefixes' }, { value: 'Suffix', label: 'Suffixes' }]} />
      {rewardGroups.map(([key, label]) => {
        const rows = choices.filter(row => rewardGroup(row)[0] === key);
        if (!rows.length) return null;
        return (
          <Stack gap={4} key={key}>
            <Text size="xs" fw={600}>{label}</Text>
            <Group gap={5}>
              {rows.map(({ affix, token }) => {
                const active = selected.includes(affix.id);
                const help = token ? affix.stats.filter(line => !line.startsWith('map ')).join(' · ')
                  : `${affix.name} can't be told apart from similar modifiers in stash search.`;
                return (
                  <Tooltip key={affix.id} label={help} multiline maw={320} events={{ hover: true, focus: true, touch: true }}>
                    <Button size="compact-xs" radius="xl" variant={active ? 'light' : 'default'} aria-pressed={active}
                      aria-disabled={!token} data-disabled={!token || undefined} onClick={() => token && toggle(affix.id)}>
                      {affix.name} · {affix.rewards[key]}%
                    </Button>
                  </Tooltip>
                );
              })}
            </Group>
          </Stack>
        );
      })}
      <Group gap={6} aria-label="Copy stash searches">
        {rolling && <CopySearch label="Rolling (2+)" query={rolling} help="Highlights maps with at least two selected modifiers." />}
        {keepers.map((query, i) => <CopySearch key={query} query={query}
          label={keepers.length === 1 ? 'Keeper (3)' : i === 0 ? 'Keeper A (3)' : 'Keeper B (3)'}
          help="Highlights maps with three selected modifiers." />)}
      </Group>
      {!rolling && <Text size="xs" c="dimmed">{count < 2 ? 'Select at least two modifiers for Rolling.'
        : 'Too long for stash search. Select fewer modifiers.'}</Text>}
      {!keepers.length && count >= 2 && <Text size="xs" c="dimmed">{count < 3 ? 'Select at least three modifiers for Keeper.'
        : 'Too long even when split into two searches. Select fewer modifiers.'}</Text>}
      {keepers.length === 2 && <Text c="dimmed" style={{ fontSize: FONT.small }}>
        Paste each search separately. Keep a map if either search highlights it.
      </Text>}
    </Stack>
  );
}
