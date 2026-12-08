import { ActionIcon, Alert, Anchor, Group, Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { authorSummaryDisplay, type AuthorSummary } from '../../../shared/publicAuthorSummary'
import { safeStrategyReader } from '../utils/safeStrategyReader'
import { COLOR, FONT } from '../utils/uiTokens'

export function AuthorProfileHeader({ id, selectedLeague, allTime, onAllTime, refreshList }: {
  id: string; selectedLeague: string; allTime: boolean; onAllTime: (value: boolean) => void; refreshList?: () => void
}) {
  const league = allTime ? '' : selectedLeague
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
  const t = data?.totals
  const maps = t?.maps ?? t?.subtotal?.maps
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
      <Stack gap={5} align="flex-end" maw="100%">
          <Group gap={6}>
            {selectedLeague && <SegmentedControl size="xs" aria-label="Author results period" value={league}
              onChange={value => onAllTime(value === '')}
              data={[{ value: selectedLeague, label: selectedLeague }, { value: '', label: 'All time' }]} />}
            <ActionIcon size="sm" variant="default" aria-label="Refresh author profile" onClick={() => { retry(n => n + 1); refreshList?.() }}><IconRefresh size={13} /></ActionIcon>
          </Group>
          <Paper withBorder radius={5} py={8} px={14} bg={COLOR.surfaceSectionContent} maw="100%" title={display?.caption}>
            <Group gap={12}>
              <Stack gap={0}>
                <Text ff="Georgia, serif" fw={500} fz={FONT.md} c={COLOR.wealthTitle}>Generational Wealth</Text>
                <Text fz={FONT.body}>{league || 'All time'}{maps != null && ` · ${maps.toLocaleString('en-US')} ${t?.maps == null ? 'recorded ' : ''}${maps === 1 ? 'map' : 'maps'}`}</Text>
              </Stack>
              <Text ff="Georgia, serif" fw={600} fz={FONT.wealthTotal} lh={1.2} style={{ fontVariantNumeric: 'tabular-nums' }}
                c={display?.wealth == null ? COLOR.textDim : display.wealth === 0 ? COLOR.text : display.wealth < 0 ? COLOR.loss : COLOR.wealthProfit}>
                {display?.wealth == null ? '—' : display.wealth.toLocaleString('en-US', { maximumFractionDigits: 3 }) + 'd'}
              </Text>
            </Group>
          </Paper>
          {display && (t?.subtotal || t?.missing_evidence || t?.ambiguous_run_identity || display.wealth === null) &&
            <Text size="xs" c="dimmed" maw="40ch">{display.caption}</Text>}
      </Stack>
    </Group>
  </Paper>
}
