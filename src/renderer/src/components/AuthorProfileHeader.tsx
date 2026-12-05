import { ActionIcon, Alert, Anchor, Group, Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { authorSummaryDisplay, type AuthorSummary } from '../../../shared/publicAuthorSummary'
import { activeKnownLeagues } from '../utils/league'
import { safeStrategyReader } from '../utils/safeStrategyReader'
import { COLOR } from '../utils/uiTokens'

export function AuthorProfileHeader({ id, league, onLeague, refreshList }: {
  id: string; league: string; onLeague: (league: string) => void; refreshList?: () => void
}) {
  const [result, setResult] = useState<AuthorSummary | null>(null)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    setError(''); setResult(null)
    void safeStrategyReader.authorSummary(id, league).then(summary => {
      if (current) setResult(summary)
    }).catch(e => { if (current) setError(e instanceof Error ? e.message : 'Author totals are unavailable.') })
    return () => { current = false }
  }, [id, league, attempt])
  const data = result?.league === (league.toLowerCase() || null) ? result : null
  const t = data?.totals, period = league || activeKnownLeagues()[0]
  const display = t && authorSummaryDisplay(t)
  return <Paper p="sm" withBorder radius="md">
    <Group justify="space-between">
      <Stack gap={3}>
        <Text size="xs" c="dimmed">Author profile</Text>
        {data && <Title order={3}>{data.author.display_name}</Title>}
        {data?.shared_in.map(c => <Text key={c.id} size="xs">Shared in <Anchor size="xs" href="https://wraeclastledger.com/#/community/home" target="_blank" rel="noreferrer">{c.name}</Anchor></Text>)}
        {display && <Text size="xs" c="dimmed">{display.counts}</Text>}
        {error ? <Alert color="red">{error}</Alert> : !data && <Text size="xs">Loading author…</Text>}
      </Stack>
      <Stack gap={3} align="flex-end">
        <Group gap="xs"><Text size="xs" c="dimmed">Generational wealth</Text>
          <ActionIcon size="sm" variant="default" aria-label="Refresh author profile" onClick={() => { retry(n => n + 1); refreshList?.() }}><IconRefresh size={13} /></ActionIcon></Group>
        <SegmentedControl size="xs" aria-label="Author results period" value={league} onChange={onLeague}
          data={[{ value: period, label: period }, { value: '', label: 'All time' }]} />
        {display && <><Text fw={700} size="lg" c={display.wealth == null ? COLOR.textMuted : display.wealth === 0 ? COLOR.text : display.wealth < 0 ? COLOR.loss : COLOR.profit}>{display.wealth == null ? '—' : display.wealth.toLocaleString('en-US', { maximumFractionDigits: 3 }) + 'd'}</Text>
          <Text size="xs" c="dimmed">{display.caption}</Text></>}
      </Stack>
    </Group>
  </Paper>
}
