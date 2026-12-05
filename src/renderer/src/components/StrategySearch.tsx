import { ActionIcon, CheckIcon, Combobox, Group, Pill, PillsInput, ScrollArea, useCombobox } from '@mantine/core'
import { IconChevronDown, IconSearch, IconX } from '@tabler/icons-react'
import { useId, useRef, useState } from 'react'
import { PUBLIC_STRATEGY_TAG_LIMIT, TAG_OPTIONS } from '../utils/strategyConstants'

const mechanics = TAG_OPTIONS.filter(option => option.value)

export function StrategySearch({ search, tags, onSearch, onTags }: {
  search: string; tags: string[]; onSearch: (text: string) => void; onTags: (tags: string[]) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  const [browseAll, setBrowseAll] = useState(false)
  const box = useCombobox({ onDropdownClose: () => box.resetSelectedOption() })
  const fragment = search.match(/\S+$/)?.[0] ?? ''
  const options = browseAll ? mechanics : mechanics.filter(option =>
    option.label.toLowerCase().includes(fragment.toLowerCase()))
  const remove = (value: string) => onTags(tags.filter(tag => tag !== value))

  function choose(value: string) {
    if (tags.includes(value)) remove(value)
    else {
      if (tags.length >= PUBLIC_STRATEGY_TAG_LIMIT) return
      onTags([...tags, value])
      if (!browseAll && fragment) onSearch(search.slice(0, -fragment.length).trimEnd())
    }
    box.resetSelectedOption()
    field.current?.focus()
  }

  return <Combobox store={box} onOptionSubmit={choose}>
    <Combobox.DropdownTarget>
      <PillsInput size="xs" id={id} label="Strategy search" className="safe-strategy-search"
        leftSection={<IconSearch size={13} aria-hidden />} onClick={() => field.current?.focus()}
        rightSectionWidth={search || tags.length ? 54 : 26} rightSectionPointerEvents="all"
        rightSection={<Group gap={0} wrap="nowrap">
          {(search || tags.length > 0) && <ActionIcon size="xs" variant="subtle" color="gray" aria-label="Clear strategy search"
            onMouseDown={e => e.preventDefault()} onClick={() => { onSearch(''); onTags([]); box.resetSelectedOption() }}>
            <IconX size={12} />
          </ActionIcon>}
          <ActionIcon size="xs" variant="subtle" color="gray" aria-label="Browse mechanics"
            onMouseDown={e => e.preventDefault()} onClick={() => {
              field.current?.focus(); setBrowseAll(true); box.resetSelectedOption(); box.openDropdown()
            }}><IconChevronDown size={13} /></ActionIcon>
        </Group>}>
        <Pill.Group gap={4}>
          <Combobox.EventsTarget>
            <PillsInput.Field id={id} ref={field} className={tags.length ? 'search-with-tags' : undefined} value={search} maxLength={120} placeholder="Title or tags"
              onFocus={() => { setBrowseAll(false); box.openDropdown() }}
              onClick={() => box.openDropdown()} onBlur={() => box.closeDropdown()}
              onChange={e => {
                onSearch(e.currentTarget.value); setBrowseAll(false); box.resetSelectedOption(); box.openDropdown()
              }}
              onKeyDown={e => {
                if (e.key === 'Backspace' && !search && tags.length) onTags(tags.slice(0, -1))
              }} />
          </Combobox.EventsTarget>
          {tags.map(value => {
            const label = mechanics.find(option => option.value === value)?.label ?? value
            return <Pill key={value} withRemoveButton removeButtonProps={{ 'aria-hidden': false, 'aria-label': 'Remove ' + label, tabIndex: 0 }}
              onRemove={() => remove(value)}>{label}</Pill>
          })}
        </Pill.Group>
      </PillsInput>
    </Combobox.DropdownTarget>
    <Combobox.Dropdown hidden={!options.length}>
      <Combobox.Options aria-label="Mechanics"><ScrollArea.Autosize mah={200}>
        {options.map(option => <Combobox.Option key={option.value} value={option.value}
          active={tags.includes(option.value)} disabled={tags.length >= PUBLIC_STRATEGY_TAG_LIMIT && !tags.includes(option.value)}>
          <Group gap="xs">{option.label}{tags.includes(option.value) && <CheckIcon size={12} />}</Group>
        </Combobox.Option>)}
      </ScrollArea.Autosize></Combobox.Options>
    </Combobox.Dropdown>
  </Combobox>
}
