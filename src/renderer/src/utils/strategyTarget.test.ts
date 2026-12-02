import { describe, expect, it, vi } from 'vitest'
import { duplicateStrategySettings } from './duplicateStrategy'
import { buildDiscordSharePayload } from './discordShareWire'
import { parseDiscordExport } from './parseDiscordExport'
import publicFixture from './__fixtures__/safe-strategy-v2.json'
import { acknowledgeStrategyTarget, migrateStrategyTarget, withStrategyTarget, type StrategyTarget } from '../../../shared/strategyTarget'
import { decodeSessionPayload, encodeSessionPayload } from '../repository/sessionPayloadCodec'
import { DEFAULT_SETTINGS, useSessionStore } from '../store/useSessionStore'
import { portableFieldsFromSessionPayload, sessionPayloadFromPortableFields } from '../../../shared/sessionPayload'
import { isWorkingPayloadMeaningful } from './workingSession'
const id = '11111111-1111-4111-8111-111111111111'
const target: StrategyTarget = { version: 1, state: 'ready', operation: 'replace', id, title: 'Example', revision: 3,
  registrationId: id, generation: id, scope: 'current', seed: null }
describe('atomic saved strategy targets', () => {
  it.each(['ready', 'acknowledged'] as const)('duplicates a %s strategy and restores its description without a target', async state => {
    const description = { title: 'Breach and Legion', notes: 'Two routes — start west.', tags: ['breach', 'legion'] }
    const source = { ...DEFAULT_SETTINGS, strategyTarget: { ...target, state }, updateTargetStrategyId: id, shareDescription: description }
    const bridge = vi.fn()
    const fresh = await duplicateStrategySettings(source, id, 'session', bridge)
    const reopened = decodeSessionPayload(encodeSessionPayload({ ...useSessionStore.getState(), settings: fresh }), DEFAULT_SETTINGS)
    expect(reopened.settings).toMatchObject({ shareDescription: description, strategyTarget: null, updateTargetStrategyId: null })
    expect(source.strategyTarget.state).toBe(state)
    expect(bridge).not.toHaveBeenCalled()
  })
  it('recovers the description of an older share from its saved wire draft', async () => {
    const parsed = parseDiscordExport('WraeclastLedger\nMaps: 12\nType: 6-mod\nMultiplier: 1x\nLeague: Allflame')!
    Object.assign(parsed, { strategyName: 'Historical', strategyNotes: 'Original note', typeTags: ['regular'] })
    const bridge = vi.fn().mockResolvedValue({ ok: true, value: { core: buildDiscordSharePayload(parsed) } })
    const fresh = await duplicateStrategySettings({ ...DEFAULT_SETTINGS, strategyTarget: target }, id, 'session', bridge)
    expect(fresh).toMatchObject({ shareDescription: { title: 'Historical', notes: 'Original note', tags: ['regular'] }, strategyTarget: null })
    expect(bridge).toHaveBeenCalledWith({ action: 'duplicate-share-source', sessionId: id, sessionIdentity: 'session', targetGeneration: id })
  })
  it('retains conflicting legacy candidates and pins for explicit review', () => {
    const migrated = migrateStrategyTarget({ updateTargetStrategyId: id, evidenceTargetStrategyId: id,
      evidenceTargetExpectedRevision: 2, evidenceTargetSetupFingerprint: 'sha256-v1:' + 'a'.repeat(64) })
    expect(migrated).toMatchObject({ state: 'legacy_review', replace: { id }, evidence: { id, revision: 2 } })
  })
  it('recovers a compacted completed share from its published description', async () => {
    const detail = { ...publicFixture.detail, title: 'Archived draft', notes: 'Original notes', tags: ['breach'] }
    const bridge = vi.fn().mockResolvedValueOnce({ ok: true, value: { strategyId: detail.id } })
      .mockResolvedValueOnce({ ok: true, value: detail })
    const fresh = await duplicateStrategySettings(DEFAULT_SETTINGS, id, 'session', bridge)
    expect(bridge).toHaveBeenLastCalledWith({ action: 'read-duplicate-description', path: '/web/v2/strategies/' + detail.id })
    expect(fresh).toMatchObject({ strategyTarget: null, shareDescription: { title: detail.title, notes: detail.notes, tags: detail.tags } })
  })
  it('starts an older duplicate with an empty description only for a missing published strategy', async () => {
    const bridge = vi.fn().mockResolvedValueOnce({ ok: true, value: { strategyId: id } })
      .mockResolvedValueOnce({ ok: false, status: 404, error: 'Unavailable' })
    const fresh = await duplicateStrategySettings({ ...DEFAULT_SETTINGS, strategyTarget: target }, id, 'session', bridge)
    expect(fresh).toMatchObject({ strategyTarget: null, shareDescription: { title: '', notes: '', tags: [] } })
  })
  it.each([[0, 'Could not reach the server'], [undefined, 'Too many strategy requests.']])(
    'preserves the source when the public lookup fails (%s)', async (status, expected) => {
      const source = { ...DEFAULT_SETTINGS, strategyTarget: target }
      const bridge = vi.fn().mockResolvedValueOnce({ ok: true, value: { strategyId: id } })
        .mockResolvedValueOnce({ ok: false, status, error: 'Too many strategy requests.' })
      await expect(duplicateStrategySettings(source, id, 'session', bridge)).rejects.toThrow(String(expected))
      expect(source.strategyTarget).toEqual(target)
    })
  it('uses the exact repository payload for save/load without author recognition', () => {
    const source = useSessionStore.getState()
    const encoded = encodeSessionPayload({ ...source, settings: withStrategyTarget(source.settings, target) })
    expect(decodeSessionPayload(encoded, DEFAULT_SETTINGS).settings.strategyTarget).toEqual(target)
    expect(decodeSessionPayload(sessionPayloadFromPortableFields(portableFieldsFromSessionPayload(encoded)), DEFAULT_SETTINGS).settings.strategyTarget).toEqual(target)
    expect(encoded).not.toHaveProperty('authorPreferences')
  })
  it('treats a saved target as protected work, but a cleared target alone is empty', () => {
    const state = useSessionStore.getState()
    const source = { ...state, maps: [], lootItems: [], baselineItems: [], baselineTotal: 0, manualLootItems: [],
      sessionNotes: '', manualStatistics: {}, loadedStrategyInfo: null, investmentNeutralization: 0, investmentDismissed: false }
    expect(isWorkingPayloadMeaningful(encodeSessionPayload({ ...source, settings: { ...DEFAULT_SETTINGS, strategyTarget: target } }), DEFAULT_SETTINGS)).toBe(true)
    expect(isWorkingPayloadMeaningful(encodeSessionPayload({ ...source, settings: { ...DEFAULT_SETTINGS, strategyTarget: null } }), DEFAULT_SETTINGS)).toBe(false)
  })
  it('atomically replaces or clears all old target fields and preserves local work', () => {
    const source = { maps: [1], updateTargetStrategyId: id, evidenceTargetExpectedRevision: 2 }
    expect(withStrategyTarget(source, target)).toMatchObject({ maps: [1], strategyTarget: target,
      updateTargetStrategyId: null, evidenceTargetExpectedRevision: null })
    expect(withStrategyTarget(source, null).strategyTarget).toBeNull()
  })
  it('records the completed revision without arming another operation', () => {
    expect(acknowledgeStrategyTarget(target, 'other', id, 4)).toBe(target)
    expect(acknowledgeStrategyTarget(target, id, id, 5)).toBe(target)
    const completed = acknowledgeStrategyTarget(target, id, id, 4)
    expect(completed).toEqual({ ...target, revision: 4, state: 'acknowledged' })
    expect(acknowledgeStrategyTarget(completed, id, id, 5)).toBe(completed)
  })
  it('fails closed for malformed saved records instead of silently clearing intent', () => {
    expect(() => migrateStrategyTarget({ strategyTarget: { ...target, scope: 'frozen' } })).toThrow()
  })
})
