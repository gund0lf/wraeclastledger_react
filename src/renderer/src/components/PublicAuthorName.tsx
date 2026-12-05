import { useContext } from 'react'
import { OpenAuthorContext } from './OpenAuthorContext'
import { Text, Tooltip } from '@mantine/core'
import type { SafeRow } from '../../../shared/safeStrategy'
import { ANONYMOUS_AUTHOR_TOOLTIP, hasPublicAuthorName, safeAuthorLabel } from '../utils/safeStrategyPresentation'

export function PublicAuthorName({ attribution, compact = false }: { attribution: SafeRow['attribution']; compact?: boolean }) {
  const named = hasPublicAuthorName(attribution), label = safeAuthorLabel(attribution)
  const open = useContext(OpenAuthorContext)
  if (named && attribution && open) return <button type="button" className={compact ? 'author-byline' : 'author-card-link'}
    onClick={e => { e.stopPropagation(); open(attribution.registration_id) }}>{label}</button>
  return <Tooltip withArrow label={named ? label : ANONYMOUS_AUTHOR_TOOLTIP}>
    <Text span c="dimmed" fs={named ? undefined : 'italic'} fw={named ? 600 : undefined}
      title={named ? label : ANONYMOUS_AUTHOR_TOOLTIP}
      aria-label={named ? label : `Anonymous — ${ANONYMOUS_AUTHOR_TOOLTIP}`}
      style={{ fontSize: 'inherit', ...(compact ? { display: 'block', minWidth: 0, flex: '0 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : { overflowWrap: 'anywhere' }) }}>
      {label}
    </Text>
  </Tooltip>
}
