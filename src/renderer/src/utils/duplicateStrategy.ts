import { parseSafeDetail } from '../../../shared/safeStrategy'
import { migrateStrategyTarget, withStrategyTarget } from '../../../shared/strategyTarget'
import type { AuthorBridge } from '../../../shared/authorHandoff'
import type { SessionSettings } from '../types'
import { decodeDiscordSharePayload } from './discordShareWire'

/** Carry descriptive fields into the new session without copying any publication identity. */
export async function duplicateStrategySettings(settings: SessionSettings, sessionId: string, identity: string,
  bridge: AuthorBridge): Promise<SessionSettings> {
  const fresh = withStrategyTarget(settings, null)
  if (fresh.shareDescription) return fresh
  const target = migrateStrategyTarget({ ...settings })
  const current = target && target.state !== 'legacy_review' ? target : null
  const source = await bridge({ action: 'duplicate-share-source', sessionId, sessionIdentity: identity,
    targetGeneration: current?.generation ?? null })
  if (!source.ok) throw new Error(source.error)
  if (source.value && 'core' in source.value) {
    const draft = decodeDiscordSharePayload(source.value.core)
    if (!draft || draft.operationError) throw new Error('Could not read the saved title, notes, and tags.')
    return { ...fresh, shareDescription: { title: draft.strategyName, notes: draft.strategyNotes, tags: draft.typeTags } }
  }
  const id = source.value?.strategyId ?? current?.id ?? (target?.state === 'legacy_review' ? (target.evidence ?? target.replace)?.id : null)
  if (!id) return fresh
  // Older completed sessions can have only the public strategy ID after compaction.
  const response = await bridge({ action: 'read-duplicate-description', path: `/web/v2/strategies/${id}` })
  if (!response.ok) {
    if (response.status === 404) return { ...fresh, shareDescription: { title: '', notes: '', tags: [] } }
    if (response.status === 0) throw new Error('Could not reach the server to read the published title, notes, and tags. Retry Duplicate as new when you’re connected.')
    throw new Error(response.error)
  }
  const detail = parseSafeDetail(response.value)
  if (detail.id !== id || detail.scope !== 'current') throw new Error('The saved strategy changed. Reopen it and try again.')
  return { ...fresh, shareDescription: { title: detail.title ?? '', notes: detail.notes ?? '', tags: [...detail.tags] } }
}
