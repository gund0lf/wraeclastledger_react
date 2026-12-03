import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconFileSpreadsheet } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useSessionKeys, useSessionStore } from '../store/useSessionStore';
import { csvRowsMatch, csvSource } from '../utils/lootCsvSources';
import { parseLootCsv } from '../utils/lootUtils';

export function ImportedLootCsvs() {
  const { baselineItems, lootItems, baselineTotal, csvSources, setCsvSources } = useSessionKeys(
    'baselineItems', 'lootItems', 'baselineTotal', 'csvSources', 'setCsvSources');
  const [opened, { open, close }] = useDisclosure(false);
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  if (!baselineItems.length && !lootItems.length && !baselineTotal) return null;
  const roles = [
    { key: 'baseline', label: 'Baseline', rows: baselineItems, exists: baselineItems.length > 0 || baselineTotal > 0 },
    { key: 'current', label: 'Return', rows: lootItems, exists: lootItems.length > 0 },
  ] as const;
  async function match(files: File[]) {
    const state = useSessionStore.getState();
    const found = new Map<'baseline' | 'current', File[]>();
    const messages: string[] = [];
    for (const file of files) {
      const rows = parseLootCsv(await file.text());
      const matches = roles.filter(role => csvRowsMatch(rows, role.rows));
      if (matches.length !== 1) {
        messages.push(file.name + (matches.length ? ' matches both snapshots.' : ' has no matching snapshot.'));
        continue;
      }
      const key = matches[0].key;
      found.set(key, [...(found.get(key) ?? []), file]);
    }
    const now = useSessionStore.getState();
    if (now.baselineItems !== state.baselineItems || now.lootItems !== state.lootItems
      || now.csvSources !== state.csvSources || now.sessionNonce !== state.sessionNonce) return;
    const next = { ...csvSources };
    for (const { key, label } of roles) {
      const matches = found.get(key);
      if (!matches) continue;
      if (matches.length > 1) { messages.push(label + ' matches multiple files. Select one.'); continue; }
      const previous = next[key];
      if (previous?.importedAt && previous.path) { messages.push(label + ' already has its original import recorded.'); continue; }
      const matched = csvSource(matches[0], null);
      next[key] = previous?.importedAt ? { ...previous, path: matched.path } : matched;
      messages.push(label + ' matched.');
    }
    if (next.baseline !== csvSources.baseline || next.current !== csvSources.current) setCsvSources(next);
    setMessage(messages.join(' '));
  }
  return <>
    <Button size="xs" variant="default" leftSection={<IconFileSpreadsheet size={13} aria-hidden />}
      aria-haspopup="dialog" onClick={open}>
      CSVs
    </Button>
    <Modal opened={opened} onClose={close} title="Imported CSVs" size="sm" centered
      closeButtonProps={{ 'aria-label': 'Close' }}>
      <Stack gap="sm">
        {roles.filter(role => role.exists).map(({ key, label }) => {
          const source = csvSources[key];
          return <div key={key}>
            <Text size="xs" fw={600}>{label}</Text>
            <Text size="xs" title={source?.path ?? undefined} style={{ overflowWrap: 'anywhere' }}>
              {source?.name ?? 'Original filename unavailable'}
            </Text>
            {source && <Group gap={6} justify="space-between">
              <Text size="xs" c="dimmed">{source.importedAt
                ? 'Imported ' + new Date(source.importedAt).toLocaleString() : 'Matched to saved rows'}</Text>
              {source.path && <Button size="compact-xs" variant="subtle" onClick={async () => {
                if (!await window.api.revealLootCsv(source.path!)) setMessage('File unavailable at its saved location.');
              }}>Show in folder</Button>}
            </Group>}
          </div>;
        })}
        {roles.some(role => role.rows.length && !csvSources[role.key]?.path) && <>
          <Text size="xs" c="dimmed">Match original CSV files to the saved loot rows to identify them and use Show in folder. Loot and profit stay the same. Re-baseline replaces the opening snapshot.</Text>
          <Button size="compact-xs" variant="default" onClick={() => input.current?.click()}>Match CSVs…</Button>
        </>}
        <input ref={input} hidden type="file" accept=".csv" multiple onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void match(files).catch(() => setMessage('Could not read the selected CSV files.'));
        }} />
        {message && <Text size="xs" role="status">{message}</Text>}
      </Stack>
    </Modal>
  </>;
}
