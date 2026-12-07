import { useMemo, useState } from 'react'
import {
  Badge,
  Button,
  Group,
  Modal,
  Progress,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  UnstyledButton
} from '@mantine/core'
import { IconCheck, IconDeviceFloppy, IconPlus } from '@tabler/icons-react'
import { rareMapChoices } from '../utils/rareMapSearch'
import { category, groups, reviewedIds, workflowSearch, type Side } from '../utils/rareWorkflowSearch'
import { activeChiselTypes } from '../utils/gameData'
import { useSessionKeys } from '../store/useSessionStore'
import { COLOR, FONT } from '../utils/uiTokens'
import { CopyGeneratedRegex, RegexLine } from '../components/ui/RegexLine'
import './RareMapWorkflow.css'

const statKeys: Record<string, string> = {
  moreCurrency: 'currency',
  moreThreads: 'threads',
  packSize: 'pack',
  rarity: 'rarity',
  moreDivCards: 'divCards'
}
export function RareMapWorkflow() {
  const { settings, updateSetting, rareMapPresets: saved, saveRareMapPreset } = useSessionKeys('settings', 'updateSetting', 'rareMapPresets', 'saveRareMapPreset')
  const [side, setSide] = useState<Side>('Prefix')
  const [selections, setSelections] = useState<Record<Side, string[]>>({ Prefix: reviewedIds, Suffix: [] })
  const [group, setGroup] = useState('currency')
  const [kind, setKind] = useState<'Potential' | 'Keeper'>('Potential')
  const [preset, setPreset] = useState('bulk')
  const [chisel, setChisel] = useState('')
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const attached = settings.rareMapRegexes ?? {}
  const selected = selections[side]
  const rows = rareMapChoices.filter((row) => row.affix.side === side)
  const availableGroups = groups.filter(([key]) => rows.some((row) => category(row) === key))
  const activeGroup = availableGroups.find(([key]) => key === group) ?? availableGroups[0]
  const chisels = activeChiselTypes()
  const adjustment = chisels[chisel]
  const stat = adjustment && statKeys[adjustment.statKey]
  const bonus = adjustment?.bonusAt20
  const output = useMemo(
    () =>
      workflowSearch(
        side,
        rareMapChoices.filter((row) => row.affix.side === side && selected.includes(row.affix.id)),
        kind,
        stat ? { stat, bonus } : undefined
      ),
    [side, selected, kind, stat, bonus]
  )
  const query = output.queries[0] ?? ''
  const role = kind === 'Keeper' ? 'keeper' : 'potential'
  const matches = !!query && query === attached[role]
  function loadPreset(id: string) {
    setPreset(id)
    const record = saved.find((s) => 'saved:' + s.name === id)
    const nextSide = record?.side === 'Suffix' ? 'Suffix' : id === 'custom' ? side : 'Prefix'
    setSide(nextSide)
    setChisel(record?.chisel ?? '')
    setGroup('currency')
    setSelections({ ...selections, [nextSide]: record?.selected ?? (id === 'bulk' ? reviewedIds : []) })
  }
  function save() {
    const title = name.trim()
    if (!title || saved.some((s) => s.name === title)) return
    saveRareMapPreset({ name: title, side, selected: [...selected], chisel })
    setPreset('saved:' + title)
    setSaving(false)
  }
  const header = (text: string) => (
    <Text size="xs" fw={700}>
      {text}
    </Text>
  )
  return (
    <Stack gap="sm" className="regex-builder-section-content">
      <Group justify="space-between" align="flex-end">
        <SegmentedControl
          aria-label="Affix side"
          size="xs"
          value={side}
          data={[
            { value: 'Prefix', label: 'Prefixes' },
            { value: 'Suffix', label: 'Suffixes' }
          ]}
          onChange={(value) => {
            setSide(value as Side)
            setPreset('custom')
          }}
        />
        <Select
          label="Preset"
          size="xs"
          value={preset}
          allowDeselect={false}
          onChange={(id) => id && loadPreset(id)}
          data={[
            { value: 'bulk', label: 'Currency, pack size & rarity' },
            { value: 'custom', label: 'Custom selection' },
            ...saved.map((s) => ({ value: 'saved:' + s.name, label: s.name }))
          ]}
        />
      </Group>
      <div className="rare-workflow-options">
        <Stack gap={2} className="rare-workflow-groups" aria-label="Reward groups">
          {availableGroups.map(([key, label]) => (
            <UnstyledButton key={key} aria-pressed={key === activeGroup[0]} onClick={() => setGroup(key)}>
              {label}
              <span>{rows.filter((r) => category(r) === key && selected.includes(r.affix.id)).length}</span>
            </UnstyledButton>
          ))}
        </Stack>
        <Stack gap={0} className="rare-workflow-rows" aria-label={activeGroup[1]}>
          {rows
            .filter((r) => category(r) === activeGroup[0])
            .map(({ affix }) => {
              const active = selected.includes(affix.id)
              return (
                <UnstyledButton
                  key={affix.id}
                  aria-pressed={active}
                  onClick={() => {
                    setPreset('custom')
                    setSelections({
                      ...selections,
                      [side]: active ? selected.filter((id) => id !== affix.id) : [...selected, affix.id]
                    })
                  }}
                >
                  <span>
                    <strong>{affix.name}</strong>
                    <Text component="span" display="block" size="xs" c="dimmed">
                      {affix.stats.filter((s) => !/^map [a-z\d_ %]+ \[-?\d+\]$/i.test(s)).join(' · ')}
                    </Text>
                  </span>
                  <strong>+{affix.rewards[activeGroup[0]]}%</strong>
                </UnstyledButton>
              )
            })}
        </Stack>
      </div>
      <Select
        size="xs"
        label="Optional chisel adjustment"
        value={chisel || 'none'}
        allowDeselect={false}
        data={[
          { value: 'none', label: 'No chisel adjustment' },
          ...Object.entries(chisels)
            .filter(([, v]) => statKeys[v.statKey])
            .map(([value, v]) => ({ value, label: v.label }))
        ]}
        onChange={(value) => {
          setChisel(value === 'none' ? '' : (value ?? ''))
          setPreset('custom')
        }}
      />
      <Stack className="regex-builder-output" p="sm" gap={8}>
        <Group justify="space-between">
          {header('Generated Regex')}
          <Badge size="xs" variant="light" color={query.length > 220 ? COLOR.warning : COLOR.profit}>
            {query.length} / 250
          </Badge>
        </Group>
        <SegmentedControl
          size="xs"
          value={kind}
          aria-label="Generated search"
          style={{ alignSelf: 'flex-start' }}
          data={['Potential', 'Keeper']}
          onChange={(value) => setKind(value as typeof kind)}
        />
        <Text size="xs" c="dimmed">
          {query && kind === 'Potential' ? 'Exalt highlighted maps.' : output.hint}
        </Text>
        {query && (
          <Text ff="monospace" style={{ fontSize: FONT.label, overflowWrap: 'anywhere', lineHeight: 1.6, color: COLOR.accent }}>
            {query}
          </Text>
        )}
        <Progress value={query.length / 2.5} color={query.length > 220 ? COLOR.warning : COLOR.profit} radius="xl" size="xs" />
        <Text size="xs" c="dimmed">
          {selected.length} selected {side === 'Prefix' ? 'prefixes' : 'suffixes'}
        </Text>
        <Group justify="flex-end" gap={6}>
          <Button
            size="xs"
            variant="default"
            disabled={!selected.length}
            leftSection={<IconDeviceFloppy size={14} />}
            onClick={() => {
              setName('')
              setSaving(true)
            }}
          >
            Save preset
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={matches ? <IconCheck size={14} /> : <IconPlus size={14} />}
            disabled={!query || matches}
            onClick={() => updateSetting('rareMapRegexes', { ...attached, [role]: query })}
          >
            {matches ? 'Added to strategy' : attached[role] ? 'Update in strategy' : 'Add to strategy'}
          </Button>
          <CopyGeneratedRegex value={query} />
        </Group>
      </Stack>
      {Object.keys(attached).length > 0 && (
        <Stack gap={4}>
          {header('Strategy regexes · Share preview')}
          {(['potential', 'keeper'] as const).map(
            (key) =>
              attached[key] && (
                <Group key={key} gap="xs" wrap="nowrap">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <RegexLine value={attached[key]} badge={key === 'potential' ? 'Potential' : 'Keeper'} />
                  </div>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    aria-label={`Remove ${key} regex`}
                    onClick={() => {
                      const remaining = { ...attached }
                      delete remaining[key]
                      updateSetting('rareMapRegexes', remaining)
                    }}
                  >
                    Remove
                  </Button>
                </Group>
              )
          )}
        </Stack>
      )}
      <Modal opened={saving} onClose={() => setSaving(false)} size="sm" title="Save preset">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <Stack>
            <TextInput
              label="Name"
              autoFocus
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              error={saved.some((s) => s.name === name.trim()) ? 'Use a different preset name.' : undefined}
            />
            <Button type="submit" disabled={!name.trim() || saved.some((s) => s.name === name.trim())}>
              Save preset
            </Button>
          </Stack>
        </form>
      </Modal>
    </Stack>
  )
}
