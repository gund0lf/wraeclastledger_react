import { afterEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { defaultShareConfirmation, parseShareIntent, selectShareIntent, SHARE_CONTENT_CHANGED } from '../../../shared/shareIntent'
import { buildDiscordSharePayload } from './discordShareWire'
import { parseDiscordExport } from './parseDiscordExport'
import { shareDraftFields } from './shareDraft'
import { FileSessionRepository } from '../../../main/sessionRepository'
import { AuthorHandoffService } from '../../../main/authorHandoffService'
import { AuthorHandoffVault } from '../../../main/authorHandoffVault'
import { deriveRepositoryPaths, deriveSessionDirectory } from '../../../main/sessionRepositoryCore'
import { LEGACY_STORE_STORAGE_KEY, LEGACY_LAYOUT_STORAGE_KEY, LEGACY_CHANGELOG_STORAGE_KEY } from '../../../shared/sessionMigration'
import { migrateSessionEnvelope } from '../repository/legacySessionMigration'
import { assertSessionRepositoryResponse, parseSessionRepositoryRequest } from '../../../shared/sessionRepositoryIpc'
import { assertSessionBodyV1 } from '../../../shared/sessionRecord'

const roots: string[] = []
const repositories: FileSessionRepository[] = []
afterEach(async () => {
  for (const repository of repositories.splice(0)) await repository.releaseLock()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const core = JSON.stringify([4, 0, null, null, null, null, null, null, null, null, null, null])
const metadata = { author: { name: 'Example', registration_id: null as string | null },
  expected_revision: null, confirmation_request_id: null }
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'wl-share-intent-'))
  roots.push(root)
  const repository = new FileSessionRepository({ userDataPath: root })
  repositories.push(repository)
  const plan = await migrateSessionEnvelope({ store: { key: LEGACY_STORE_STORAGE_KEY,
    rawValue: await readFile(new URL('./__fixtures__/wp14/active-named-dirty-envelope.json', import.meta.url), 'utf8') },
    layout: { key: LEGACY_LAYOUT_STORAGE_KEY, rawValue: '{"fixture":"layout"}' },
    changelog: { key: LEGACY_CHANGELOG_STORAGE_KEY, rawValue: '1.0.79' } },
  { repositoryId: 'intent-test', operationId: 'intent-migration', now: new Date('2026-10-01T00:00:00Z') })
  const bootstrap = await repository.bootstrap({ operation: 'bootstrap', migrationPlan: plan })
  const target = bootstrap.workflow.viewedTarget
  const viewed = await repository.load({ operation: 'load', target, mode: 'inspect' })
  assertSessionRepositoryResponse({ ok: true, operation: 'load', data: viewed })
  const context = { sessionId: (target.kind === 'working' ? 'working' : target.sessionId) + ':1', generation: randomUUID() }
  return { root, repository, context, target, sessionIdentity: viewed.sessionIdentity! }
}
it('keeps a canonical immutable snapshot; registration confirmation does not make a new intent', () => {
  const createId = vi.fn(randomUUID)
  const first = selectShareIntent(null, 'session', core, metadata, false, createId)
  expect(selectShareIntent(first, 'session', core, { ...metadata,
    author: { name: 'Example', registration_id: randomUUID() } }, false, createId)).toEqual(first)
  expect(createId).toHaveBeenCalledTimes(1)
  expect(() => selectShareIntent(first, 'session', core, { ...metadata,
    author: { name: 'Different', registration_id: null } }, false, createId)).toThrow('explicitly')
  const changed = JSON.stringify([4, 0, 'changed', null, null, null, null, null, null, null, null, null])
  expect(() => selectShareIntent(first, 'session', changed, metadata, false, createId)).toThrow('explicitly')
  const deliberate = selectShareIntent(first, 'session', core, metadata, true, createId)
  expect(deliberate.intentId).not.toBe(first.intentId)
  expect(deliberate.core).toBe(first.core)
  expect(() => parseShareIntent({ ...first, token: 'not-persistable' })).toThrow()
})
it.each([[false, false, true], [false, true, false], [true, false, false], [true, true, false]])(
  'defaults confirmation for continuation=%s saved=%s to %s', (continuation, saved, expected) => {
    expect(defaultShareConfirmation(continuation, saved)).toBe(expected)
  })
it('serializes concurrent preparations and keeps the durable intent after a repository restart', async () => {
  const f = await setup()
  const results = await Promise.all(Array.from({ length: 4 }, () =>
    f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false)))
  expect(new Set(results.map(r => r.intentId)).size).toBe(1)
  await f.repository.releaseLock()
  const restarted = new FileSessionRepository({ userDataPath: f.root })
  repositories.push(restarted)
  await restarted.bootstrap({ operation: 'bootstrap' })
  const again = await restarted.prepareShareIntent(f.context.sessionId.replace(':1', ':2'), core, metadata, false)
  expect(again).toEqual(results[0])
  const deliberate = await restarted.prepareShareIntent(f.context.sessionId, core, metadata, true)
  expect(deliberate.intentId).not.toBe(again.intentId)
})
it('restores share-only fields through the queued read after reopen/restart without rotating identity', async () => {
  const f = await setup()
  const parsed = parseDiscordExport('WraeclastLedger\nMaps: 12\nType: 6-mod\nMultiplier: 1x\nLeague: Allflame')!
  Object.assign(parsed, { strategyName: 'TEST ONLY Alpha', strategyNotes: 'Synthetic note', typeTags: ['regular'],
    isGroupPlay: true, groupSize: 3, sessionMinutes: 22 })
  const savedCore = buildDiscordSharePayload(parsed)
  const first = await f.repository.prepareShareIntent(f.context.sessionId, savedCore, metadata, false, f.sessionIdentity)
  for (const context of [f.context.sessionId, f.context.sessionId.replace(':1', ':2')]) {
    const draft = await f.repository.readShareCore(context, f.sessionIdentity)
    expect(draft).toEqual({ core: savedCore, author: metadata.author })
    expect(shareDraftFields(draft!.core)).toEqual({ title: 'TEST ONLY Alpha', notes: 'Synthetic note',
      tags: ['regular'], group: true, groupSize: 3, time: '22' })
  }
  await f.repository.releaseLock()
  const restarted = new FileSessionRepository({ userDataPath: f.root }); repositories.push(restarted)
  await restarted.bootstrap({ operation: 'bootstrap' })
  expect(await restarted.readShareCore(f.context.sessionId, f.sessionIdentity)).toEqual({ core: savedCore, author: metadata.author })
  expect((await restarted.prepareShareIntent(f.context.sessionId, savedCore, metadata, false, f.sessionIdentity)).intentId)
    .toBe(first.intentId)
  await expect(restarted.readShareCore(f.context.sessionId, 'another-session')).rejects.toThrow('selected session')
  await expect(restarted.readShareCore('another:1', f.sessionIdentity)).rejects.toThrow('selected session')
  parsed.strategyName = 'Corrected title'
  await expect(restarted.prepareShareIntent(f.context.sessionId, buildDiscordSharePayload(parsed), metadata, false, f.sessionIdentity))
    .rejects.toThrow(SHARE_CONTENT_CHANGED)
  expect(SHARE_CONTENT_CHANGED).toContain('not posted')
  expect(SHARE_CONTENT_CHANGED).toContain('already posted')
  expect(SHARE_CONTENT_CHANGED).toContain('Replace and Continue strategy')
})

it('share-draft IPC is a closed, identity-bound local read without activating online author work', async () => {
  const f = await setup(), exchange = vi.fn(), readClipboard = vi.fn()
  const service = new AuthorHandoffService({ origin: 'http://127.0.0.1:43181',
    vault: new AuthorHandoffVault(join(f.root, 'vault'), { isEncryptionAvailable: () => false,
      encryptString: () => { throw Error('No vault') }, decryptString: () => { throw Error('No vault') } }),
    exchange, readClipboard, readShareCore: (...args) => f.repository.readShareCore(...args) })
  const request = { action: 'share-draft', sessionId: f.context.sessionId, sessionIdentity: f.sessionIdentity }
  expect(await service.handle(request)).toEqual({ ok: true, value: null })
  await f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false, f.sessionIdentity)
  expect(await service.handle(request)).toEqual({ ok: true, value: { core, author: metadata.author } })
  const duplicateRequest = { ...request, action: 'duplicate-share-source', targetGeneration: null }
  expect(await service.handle(duplicateRequest)).toEqual({ ok: true, value: { core } })
  expect((await service.handle({ ...duplicateRequest, sessionIdentity: 'old-view' })).ok).toBe(false)
  for (const bad of [{ ...request, extra: true }, { ...request, sessionIdentity: '' },
    { ...request, sessionId: 'x'.repeat(129) }, { ...request, sessionIdentity: 'old-view' }])
    expect((await service.handle(bad)).ok).toBe(false)
  expect(exchange).not.toHaveBeenCalled(); expect(readClipboard).not.toHaveBeenCalled()
})
it.each(['unavailable', 'corrupt'] as const)('keeps an existing protected draft intact when storage is %s', async fault => {
  const f = await setup(), directory = join(f.root, 'vault')
  const protection = { isEncryptionAvailable: () => true,
    encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }
  const vault = new AuthorHandoffVault(directory, protection), epoch = randomUUID()
  await f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false, f.sessionIdentity)
  const savedCore = JSON.stringify([4, 0, null, null, null, null, null, null, null, 'Protected title', 'Protected notes', null])
  await vault.prepareDurable({ sessionIdentity: f.sessionIdentity, sessionId: f.context.sessionId,
    targetGeneration: null, operation: { kind: 'publication', strategy_id: null, revision: null }, epoch,
    core: savedCore, metadata }, async raw => {
      const body = raw as { id: string; draft_revision: number }
      return { id: body.id, epoch, draft_revision: body.draft_revision, kind: 'publication', state: 'ready', outcome: null }
    })
  const file = join(directory, 'author-handoffs.enc')
  if (fault === 'corrupt') await writeFile(file, 'synthetic unreadable protected store')
  const before = await readFile(file)
  const exchange = vi.fn(), readClipboard = vi.fn(() => '')
  const service = new AuthorHandoffService({ origin: 'http://127.0.0.1:43181',
    vault: new AuthorHandoffVault(directory, { ...protection, isEncryptionAvailable: () => fault !== 'unavailable' }),
    exchange, readClipboard, readShareCore: (...args) => f.repository.readShareCore(...args) })
  expect(await service.handle({ action: 'share-draft', sessionId: f.context.sessionId, sessionIdentity: f.sessionIdentity }))
    .toMatchObject({ ok: false, error: expect.stringContaining(fault === 'corrupt'
      ? 'sharing is paused to avoid posting anything twice'
      : 'Saved drafts and results have not been changed') })
  expect(await readFile(file)).toEqual(before)
  expect(exchange).not.toHaveBeenCalled(); expect(readClipboard).not.toHaveBeenCalled()
  if (fault === 'unavailable') expect(await vault.readableDurableDraft(f.sessionIdentity))
    .toMatchObject({ core: savedCore, author: metadata.author })
})
it('explains why copying is blocked without encryption and preserves an older local draft', async () => {
  const f = await setup(), directory = join(f.root, 'vault'), epoch = randomUUID()
  await f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false, f.sessionIdentity)
  const before = await f.repository.readShareCore(f.context.sessionId, f.sessionIdentity)
  const exchange = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.method).toBe('GET')
    expect(url.endsWith('/state')).toBe(true)
    return { schema_version: 1, epoch, author_actions_available: true }
  })
  const encryptString = vi.fn(() => { throw Error('Encryption unavailable') }), readClipboard = vi.fn(() => '')
  const service = new AuthorHandoffService({ origin: 'http://127.0.0.1:43181',
    vault: new AuthorHandoffVault(directory, { isEncryptionAvailable: () => false, encryptString,
      decryptString: () => { throw Error('No encrypted store') } }), exchange, readClipboard,
    readShareCore: (...args) => f.repository.readShareCore(...args) })
  await service.handle({ action: 'activate', context: f.context })
  expect(await service.handle({ action: 'publication', context: f.context, core, metadata,
    confirmation: true, newIntent: false, sessionIdentity: f.sessionIdentity })).toEqual({ ok: false,
    storageCode: 'encryption_unavailable',
    error: 'Sharing is unavailable because this PC cannot open secure encrypted storage. Saved drafts and results have not been changed. Restore access to your system’s secure storage before sharing.' })
  expect(await f.repository.readShareCore(f.context.sessionId, f.sessionIdentity)).toEqual(before)
  await expect(readFile(join(directory, 'author-handoffs.enc'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(encryptString).not.toHaveBeenCalled(); expect(readClipboard).not.toHaveBeenCalled()
  expect(exchange).not.toHaveBeenCalled()
})
it('refuses another selected session and corrupt intent state without replacing it', async () => {
  const f = await setup()
  await expect(f.repository.prepareShareIntent('different:1', core, metadata, false)).rejects.toThrow('selected session')
  const first = await f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false)
  const directory = f.target.kind === 'working' ? join(f.root, 'ledger-data', 'working')
    : deriveSessionDirectory(join(f.root, 'ledger-data'), first.sessionId)
  const file = join(directory, 'share-intent', 'current.wlrec')
  await writeFile(file, 'synthetic damaged record')
  await expect(f.repository.prepareShareIntent(f.context.sessionId, core, metadata, true)).rejects.toThrow()
  expect(await readFile(file, 'utf8')).toBe('synthetic damaged record')
})
it('production handoff persists before Copy; re-preparation and name confirmation refresh retain the v7 intent', async () => {
  const f = await setup()
  const epoch = randomUUID()
  const requests = new Map<string, string>()
  const exchange = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/state')) return { schema_version: 1, epoch, author_actions_available: true }
    if (init.method === 'PUT' && url.endsWith('/shares')) {
      const body = JSON.parse(init.body as string)
      const saved = JSON.parse(await readFile(join(f.root, 'vault', 'author-handoffs.enc'), 'utf8'))
      expect(saved.shares[0].id).toBe(body.id)
      expect(saved.shares[0].proposed.revision).toBe(body.draft_revision)
      return { id: body.id, epoch, draft_revision: body.draft_revision, kind: 'publication', state: 'ready', outcome: null }
    }
    if (init.method === 'DELETE') return { request_id: url.split('/').at(-1), status: 'cancelled' }
    const client = JSON.parse(init.body as string).client_request_id
    if (!requests.has(client)) requests.set(client, randomUUID())
    return { request_id: requests.get(client), expires_at: new Date(Date.now() + 600000).toISOString() }
  })
  const service = new AuthorHandoffService({ origin: 'http://127.0.0.1:43181',
    vault: new AuthorHandoffVault(join(f.root, 'vault'), { isEncryptionAvailable: () => true,
      encryptString: v => Buffer.from(v), decryptString: v => v.toString() }),
    readClipboard: () => { throw Error('No implicit clipboard') }, exchange,
    readShareCore: (...args) => f.repository.readShareCore(...args) })
  const prepare = async (confirmation: boolean, context = f.context) => {
    await service.handle({ action: 'activate', context })
    const result = await service.handle({ action: 'publication', context, core, metadata, confirmation, newIntent: false,
      sessionIdentity: f.sessionIdentity })
    expect(result.ok).toBe(true)
    if (!result.ok) throw Error(result.error)
    const wire = result.value as { token: string }
    return JSON.parse(brotliDecompressSync(Buffer.from(wire.token.slice(4), 'base64url')).toString())
  }
  await service.handle({ action: 'activate', context: f.context })
  for (const sessionIdentity of [undefined, '', 'stale-view', 'x'.repeat(129)]) {
    const refused = await service.handle({ action: 'publication', context: f.context, core, metadata,
      confirmation: true, newIntent: false, sessionIdentity })
    expect(refused.ok).toBe(false)
  }
  expect(exchange).not.toHaveBeenCalled()
  const first = await prepare(false)
  expect(first[0]).toBe(7)
  expect(await prepare(false)).toEqual(first)
  expect((await service.handle({ action: 'cancel-publication', context: f.context, sessionIdentity: f.sessionIdentity })).ok).toBe(false)
  const confirmed = await prepare(true)
  expect(confirmed[2].share_intent_id).toBe(first[2].share_intent_id)
  expect(confirmed[2].confirmation_request_id).not.toBeNull()
  const next = { ...f.context, generation: randomUUID() }
  const refreshed = await prepare(true, next)
  expect(refreshed[2].share_intent_id).toBe(first[2].share_intent_id)
  expect(refreshed[2].confirmation_request_id).toBe(confirmed[2].confirmation_request_id)
  expect((await service.handle({ action: 'cancel', context: next, requestId: refreshed[2].confirmation_request_id })).ok).toBe(true)
  const replacement = await prepare(true, next)
  expect(replacement[2].share_intent_id).toBe(first[2].share_intent_id)
  expect(replacement[2].confirmation_request_id).not.toBe(confirmed[2].confirmation_request_id)
})
it('an uncertain durable preparation keeps its persisted identity for a retry through the real selected repository', async () => {
  const f = await setup()
  const epoch = randomUUID(), proposals: Record<string, unknown>[] = []
  const exchange = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/state')) return { schema_version: 1, epoch, author_actions_available: true }
    if (url.endsWith('/shares') && init.method === 'PUT') {
      const body = JSON.parse(init.body as string)
      proposals.push(body)
      const persisted = JSON.parse(await readFile(join(f.root, 'vault', 'author-handoffs.enc'), 'utf8'))
      expect(persisted.shares[0].id).toBe(body.id)
      if (proposals.length === 1) throw Error('synthetic lost preparation response')
      return { id: body.id, epoch, draft_revision: body.draft_revision, kind: 'publication', state: 'ready', outcome: null }
    }
    throw Error('Unexpected route')
  })
  const service = new AuthorHandoffService({ origin: 'http://127.0.0.1:43181',
    vault: new AuthorHandoffVault(join(f.root, 'vault'), { isEncryptionAvailable: () => true,
      encryptString: v => Buffer.from(v), decryptString: v => v.toString() }),
    readClipboard: () => { throw Error('No clipboard') }, exchange,
    readShareCore: (...args) => f.repository.readShareCore(...args) })
  await service.handle({ action: 'activate', context: f.context })
  const request = { action: 'publication', context: f.context, core, metadata, confirmation: false,
    sessionIdentity: f.sessionIdentity, newIntent: false }
  expect((await service.handle(request)).ok).toBe(false)
  expect(proposals).toHaveLength(1)
  const retry = await service.handle(request)
  expect(retry.ok).toBe(true)
  if (!retry.ok) throw Error(retry.error)
  const decoded = JSON.parse(brotliDecompressSync(Buffer.from((retry.value as { token: string }).token.slice(4), 'base64url')).toString())
  expect(decoded[2].share_intent_id).toBe(proposals[0].id)
  expect(proposals).toHaveLength(2)
  expect(proposals[1]).toEqual(proposals[0])
})

it('preserves the original publication when naming a run and starts an independent share when duplicating it', async () => {
  const f = await setup()
  const working = { kind: 'working' } as const
  await f.repository.save({ operation: 'save', target: working, expectedGeneration: null, payload: { maps: [] } })
  const loaded = await f.repository.load({ operation: 'load', target: working, mode: 'resume' })
  const first = await f.repository.prepareShareIntent('working:1', core, metadata, false)
  expect(first.sessionId).toMatch(/^working:/)
  const named = await f.repository.save(parseSessionRepositoryRequest({ operation: 'save',
    target: { kind: 'new', name: 'Synthetic named' }, expectedGeneration: null,
    payload: loaded.payload, inheritShareIntentFrom: working }) as Parameters<FileSessionRepository['save']>[0])
  if (named.target.kind !== 'session') throw Error('Expected named session')
  const second = await f.repository.prepareShareIntent(named.target.sessionId + ':2', core, metadata, false)
  expect(second.intentId).toBe(first.intentId)
  const duplicate = await f.repository.save({ operation: 'save', target: { kind: 'new', name: 'Synthetic duplicate' },
    expectedGeneration: null, payload: loaded.payload, duplicateFrom: { sessionId: named.target.sessionId, generation: named.generation } })
  if (duplicate.target.kind !== 'session') throw Error('Expected duplicate session')
  const third = await f.repository.prepareShareIntent(duplicate.target.sessionId + ':3', core, metadata, false)
  expect(third.intentId).not.toBe(first.intentId)
  expect(duplicate.summary!.createdAt).toBe(named.summary!.createdAt)
  await expect(f.repository.save({ operation: 'save', target: { kind: 'new', name: 'Stale' },
    expectedGeneration: null, payload: loaded.payload, duplicateFrom: { sessionId: named.target.sessionId, generation: named.generation + 1 } }))
    .rejects.toThrow('source session changed')
  const portable = (await f.repository.exportDocument({ operation: 'export', sessionIds: [duplicate.target.sessionId] })).document
  expect(portable).not.toContain(first.intentId)
  expect(portable).not.toContain('share_intent_id')
  await expect(f.repository.save({ operation: 'save', target: { kind: 'new', name: 'Stale copy' },
    expectedGeneration: null, payload: { maps: ['changed'] }, inheritShareIntentFrom: duplicate.target }))
    .rejects.toThrow('source session changed')
  expect(() => parseSessionRepositoryRequest({ operation: 'save', target: working,
    expectedGeneration: 1, payload: {}, inheritShareIntentFrom: working })).toThrow('named copy')
})

// Allow time for disk writes and repository recovery on hosted Windows runners.
it('persists inherited intent before the new session commit and retries without minting another intent', async () => {
  const f = await setup()
  const original = await f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false)
  const loaded = await f.repository.load({ operation: 'load', target: f.target, mode: 'inspect' })
  await f.repository.releaseLock()
  let failCommit = true
  const restarted = new FileSessionRepository({ userDataPath: f.root, onSessionCommit: async () => {
    if (failCommit) throw Error('synthetic interruption after intent')
  } })
  repositories.push(restarted)
  await restarted.bootstrap({ operation: 'bootstrap' })
  const request = { operation: 'save' as const, target: { kind: 'new' as const, name: 'Synthetic retry' },
    expectedGeneration: null, payload: loaded.payload, inheritShareIntentFrom: f.target }
  await expect(restarted.save(request)).rejects.toThrow('synthetic interruption')
  await restarted.releaseLock()
  const recovered = new FileSessionRepository({ userDataPath: f.root })
  repositories.push(recovered)
  const recovery = await recovered.bootstrap({ operation: 'bootstrap' })
  expect(recovery.sessions.filter(s => s.status === 'damaged')).toHaveLength(1)
  failCommit = false
  const saved = await recovered.save(request)
  if (saved.target.kind !== 'session') throw Error('Expected named copy')
  expect((await recovered.prepareShareIntent(saved.target.sessionId + ':2', core, metadata, false)).intentId)
    .toBe(original.intentId)
}, 15_000)

it('New Session does not reuse the previous unnamed publication after that run was named', async () => {
  const f = await setup(), working = { kind: 'working' } as const
  const firstSave = await f.repository.save({ operation: 'save', target: working, expectedGeneration: null,
    payload: { maps: ['synthetic run'] } })
  await f.repository.load({ operation: 'load', target: working, mode: 'resume' })
  const first = await f.repository.prepareShareIntent('working:1', core, metadata, false)
  const named = await f.repository.save({ operation: 'save', target: { kind: 'new', name: 'Synthetic preserved' },
    expectedGeneration: null, payload: { maps: ['synthetic run'] }, inheritShareIntentFrom: working })
  await f.repository.save({ operation: 'save', target: working, expectedGeneration: firstSave.generation,
    payload: { maps: [] }, replacement: true, freshEmptyWorking: true })
  await f.repository.load({ operation: 'load', target: working, mode: 'resume' })
  const next = await f.repository.prepareShareIntent('working:2', core, metadata, false)
  expect(next.intentId).not.toBe(first.intentId)
  if (named.target.kind !== 'session') throw Error('Expected named copy')
  await f.repository.load({ operation: 'load', target: named.target, mode: 'view' })
  expect((await f.repository.prepareShareIntent(named.target.sessionId + ':3', core, metadata, false)).intentId).toBe(first.intentId)
})

it('Recently Deleted restores a working share as a named session without losing its intent across save and restart', async () => {
  const f = await setup(), working = { kind: 'working' } as const
  const old = await f.repository.save({ operation: 'save', target: working, expectedGeneration: null,
    payload: { maps: ['synthetic recoverable run'] } })
  await f.repository.load({ operation: 'load', target: working, mode: 'resume' })
  const first = await f.repository.prepareShareIntent('working:1', core, metadata, false)
  await f.repository.save({ operation: 'save', target: working, expectedGeneration: old.generation,
    payload: { maps: [] }, replacement: true, freshEmptyWorking: true })
  const trash = await f.repository.trashList({ operation: 'trash-list' })
  expect(trash.entries).toHaveLength(1)
  const restored = await f.repository.trashRestore({ operation: 'trash-restore', recoveryId: trash.entries[0].recoveryId })
  const target = { kind: 'session', sessionId: restored.restoredSessionId } as const
  const loaded = await f.repository.load({ operation: 'load', target, mode: 'view' })
  const context = target.sessionId + ':2'
  expect((await f.repository.prepareShareIntent(context, core, metadata, false)).intentId).toBe(first.intentId)
  await f.repository.save({ operation: 'save', target, expectedGeneration: loaded.generation, payload: loaded.payload })
  await f.repository.releaseLock()
  const restarted = new FileSessionRepository({ userDataPath: f.root })
  repositories.push(restarted)
  await restarted.bootstrap({ operation: 'bootstrap' })
  expect((await restarted.prepareShareIntent(context, core, metadata, false)).intentId).toBe(first.intentId)
  const exported = (await restarted.exportDocument({ operation: 'export', sessionIds: [target.sessionId] })).document
  expect(exported).not.toContain('shareIntentScope')
  expect(exported).not.toContain(first.intentId)
})

it('validates the optional local intent scope without adding it to the portable payload', () => {
  const body = { kind: 'named', id: 'synthetic', name: 'Synthetic', createdAt: '2026-10-10T00:00:00Z',
    updatedAt: '2026-10-10T00:00:00Z', generation: 1, semanticHash: 'a'.repeat(64), summary: {}, payload: {} }
  expect(() => assertSessionBodyV1(body)).not.toThrow()
  expect(() => assertSessionBodyV1({ ...body, shareIntentScope: 'working:synthetic' })).not.toThrow()
  for (const shareIntentScope of ['', 'a'.repeat(129), null, 1])
    expect(() => assertSessionBodyV1({ ...body, shareIntentScope })).toThrow('shareIntentScope')
})

it('does not attach an old-view share queued behind an in-flight working replacement', async () => {
  const f = await setup(), working = { kind: 'working' } as const
  const saved = await f.repository.save({ operation: 'save', target: working, expectedGeneration: null,
    payload: { maps: ['old visible run'] } })
  assertSessionRepositoryResponse({ ok: true, operation: 'save', data: saved })
  await f.repository.load({ operation: 'load', target: working, mode: 'resume' })
  await f.repository.releaseLock()
  let arrived!: () => void, release!: () => void
  const entered = new Promise<void>(resolve => { arrived = resolve })
  const held = new Promise<void>(resolve => { release = resolve })
  const repository = new FileSessionRepository({ userDataPath: f.root, onSessionCommit: async () => {
    arrived(); await held
  } })
  repositories.push(repository)
  await repository.bootstrap({ operation: 'bootstrap' })
  const replacement = repository.save({ operation: 'save', target: working, expectedGeneration: saved.generation,
    payload: { maps: [] }, replacement: true, freshEmptyWorking: true })
  await entered
  // The existing New Session UI can still show the old view while this commit waits.
  const stale = repository.prepareShareIntent('working:1', core, metadata, false, saved.sessionIdentity)
  const refusal = expect(stale).rejects.toThrow('selected session')
  const staleRead = repository.readShareCore('working:1', saved.sessionIdentity!)
  const readRefusal = expect(staleRead).rejects.toThrow('selected session')
  release()
  await replacement
  await refusal
  await readRefusal
  const current = await repository.load({ operation: 'load', target: working, mode: 'inspect' })
  expect(current.sessionIdentity).not.toBe(saved.sessionIdentity)
  const differentCore = JSON.stringify([4, 0, 'new run', null, null, null, null, null, null, null, null, null])
  await expect(repository.prepareShareIntent('working:2', differentCore, metadata, false, current.sessionIdentity))
    .resolves.toMatchObject({ core: differentCore })
})

it('keeps replay identity when a Recently Deleted named session collides with an existing identity', async () => {
  const f = await setup()
  if (f.target.kind !== 'session') throw Error('Expected named fixture')
  await f.repository.save({ operation: 'save', target: { kind: 'working' }, expectedGeneration: null, payload: { maps: [] } })
  const first = await f.repository.prepareShareIntent(f.context.sessionId, core, metadata, false)
  const loaded = await f.repository.load({ operation: 'load', target: f.target, mode: 'inspect' })
  const deleted = await f.repository.delete({ operation: 'delete', sessionId: f.target.sessionId,
    expectedGeneration: loaded.generation })
  await f.repository.releaseLock()
  // Synthetic restored-backup collision, entirely inside this disposable profile.
  await cp(join(deriveRepositoryPaths(f.root).trash, deleted.recoveryId),
    deriveSessionDirectory(join(f.root, 'ledger-data'), f.target.sessionId), { recursive: true, errorOnExist: true })
  const repository = new FileSessionRepository({ userDataPath: f.root })
  repositories.push(repository)
  await repository.bootstrap({ operation: 'bootstrap' })
  const restored = await repository.trashRestore({ operation: 'trash-restore', recoveryId: deleted.recoveryId })
  expect(restored.restoredSessionId).not.toBe(f.target.sessionId)
  const target = { kind: 'session', sessionId: restored.restoredSessionId } as const
  const view = await repository.load({ operation: 'load', target, mode: 'view' })
  expect((await repository.prepareShareIntent(target.sessionId + ':2', core, metadata, false, view.sessionIdentity)).intentId)
    .toBe(first.intentId)
})

it('retries an interrupted working-to-named conversion after restart without losing its share identity', async () => {
  const f = await setup(), working = { kind: 'working' } as const
  const saved = await f.repository.save({ operation: 'save', target: working, expectedGeneration: null,
    payload: { maps: ['recoverable run'] } })
  await f.repository.load({ operation: 'load', target: working, mode: 'resume' })
  const first = await f.repository.prepareShareIntent('working:1', core, metadata, false)
  await f.repository.save({ operation: 'save', target: working, expectedGeneration: saved.generation,
    payload: { maps: [] }, replacement: true, freshEmptyWorking: true })
  const trash = await f.repository.trashList({ operation: 'trash-list' })
  await f.repository.releaseLock()
  const interrupted = new FileSessionRepository({ userDataPath: f.root, onTrashRestoreBoundary: () => {
    throw Error('synthetic interruption after identity conversion')
  } })
  repositories.push(interrupted)
  await interrupted.bootstrap({ operation: 'bootstrap' })
  await expect(interrupted.trashRestore({ operation: 'trash-restore', recoveryId: trash.entries[0].recoveryId }))
    .rejects.toThrow('synthetic interruption')
  await interrupted.releaseLock()
  const repository = new FileSessionRepository({ userDataPath: f.root })
  repositories.push(repository)
  await repository.bootstrap({ operation: 'bootstrap' })
  const restored = await repository.trashRestore({ operation: 'trash-restore', recoveryId: trash.entries[0].recoveryId })
  const target = { kind: 'session', sessionId: restored.restoredSessionId } as const
  const view = await repository.load({ operation: 'load', target, mode: 'view' })
  expect((await repository.prepareShareIntent(target.sessionId + ':2', core, metadata, false, view.sessionIdentity)).intentId)
    .toBe(first.intentId)
})
