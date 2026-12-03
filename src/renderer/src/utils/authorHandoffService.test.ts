import { afterEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { AuthorHandoffVault, ProtectedShareStorageError, type ProtectedShareStorageCode } from '../../../main/authorHandoffVault'
import { AuthorHandoffService, AuthorExchangeError, authorJsonFetch } from '../../../main/authorHandoffService'
import { authorServiceOrigin, PRODUCTION_STRATEGY_API_ORIGIN } from '../../../shared/strategyApi'
import { parseAuthorPreferences, emptyAuthorPreferences } from '../../../shared/authorRecognition'
import { validateAuthorManagement } from '../../../shared/authorHandoff'
import authorRoutes from './__fixtures__/author-handoff-routes.json'
const directories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks(); vi.useRealTimers()
  for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true })
})
const context = () => ({ sessionId: 'working:1', generation: randomUUID() })
const origin = 'http://127.0.0.1:43181'
it.each(['encryption_unavailable', 'damaged', 'full', 'io', 'recovery_required'] as ProtectedShareStorageCode[])(
  'shows the distinct %s storage message without provider contact or secret details', async code => {
    const exchange = vi.fn(async () => { throw new Error('No provider call expected') })
    const { service, vault } = await setup(exchange), c = context()
    await service.handle({ action: 'activate', context: c })
    const error = new ProtectedShareStorageError(code)
    const initialization = vi.spyOn(vault, 'discardInterrupted').mockRejectedValueOnce(error)
    const request = { action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } }
    expect(await service.handle(request)).toEqual({ ok: false, error: error.message, storageCode: code })
    expect(exchange).not.toHaveBeenCalled()
    // A retry rechecks the same store; it does not hide a later save error.
    initialization.mockResolvedValueOnce()
    vi.spyOn(vault, 'prepare').mockRejectedValueOnce(error)
    expect(await service.handle(request)).toEqual({ ok: false, error: error.message, storageCode: code })
    expect(exchange).not.toHaveBeenCalled()
  })
it('the gated public reader cannot address private routes or external hosts and never initializes the vault', async () => {
  const exchange = vi.fn(async () => ({ schema_version: 2 }))
  const { service, vault, clipboard } = await setup(exchange)
  const storage = vi.spyOn(vault, 'discardInterrupted')
  for (const path of ['/strategies', '/desktop/v1/author-handoffs', 'https://evil.invalid/web/v2/strategies', '/web/v2/strategies/../private'])
    expect((await service.handle({ action: 'read', path })).ok).toBe(false)
  expect((await service.handle({ action: 'read', path: '/web/v2/strategies?limit=20' })).ok).toBe(true)
  expect(exchange).toHaveBeenCalledTimes(1)
  expect(exchange.mock.calls[0][1]).toEqual({ method: 'GET' })
  expect(storage).not.toHaveBeenCalled(); expect(clipboard).not.toHaveBeenCalled()
})
it.each([
  [403, { error: 'private_upstream_detail' }, 'Could not load the public strategy data. Refresh and retry.'],
  [404, { error: 'not_found', field: 'strategy_id', reason: 'private detail' }, 'This strategy or retrospective is no longer available. Refresh the results.'],
  [409, { error: 'refresh_required', field: 'cursor', reason: 'private detail' }, 'The strategy results changed. Refresh to continue.'],
  [410, { error: 'update_required', message: 'private detail' }, 'Update WraeclastLedger to the latest stable version to continue browsing. Local tracking and saved sessions are still available.'],
  [429, { error: 'private_upstream_detail' }, 'Too many strategy requests. The server did not provide a retry time; try again later.'],
  [503, { error: 'online_strategies_temporarily_unavailable', message: 'private detail' }, 'Online strategies are temporarily unavailable. Retry later. Local tracking and saved sessions are still available.'],
] as const)('keeps a failed public read (%s) on its exact endpoint and masks the error body', async (status, error, message) => {
  const path = '/web/v2/retrospectives/11111111-1111-4111-8111-111111111111/strategies?limit=20'
  const payload = { schema_version: 2, scope: 'frozen' }
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(error), { status }))
    .mockResolvedValueOnce(new Response(JSON.stringify(payload)))
  const { service, vault, clipboard } = await setup((url, init) => authorJsonFetch(url, init, fetcher))
  const storage = vi.spyOn(vault, 'discardInterrupted')
  expect(await service.handle({ action: 'read', path })).toEqual({ ok: false, error: message })
  // A failed read cannot disable the safe reader and send the renderer to legacy routes.
  expect(await service.handle({ action: 'available' })).toEqual({ ok: true, value: true })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(await service.handle({ action: 'read', path })).toEqual({ ok: true, value: payload })
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([origin + path, origin + path])
  for (const [, init] of fetcher.mock.calls) {
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store' })
    expect(init.headers).toBeUndefined(); expect(init.body).toBeUndefined()
  }
  expect(storage).not.toHaveBeenCalled(); expect(clipboard).not.toHaveBeenCalled()
})
it('masks malformed public responses and network errors without retrying another endpoint', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('private HTML, not JSON', { status: 503 }))
    .mockRejectedValueOnce(new Error('private connection details'))
    .mockResolvedValueOnce(new Response('"' + 'x'.repeat(16385) + '"'))
  const { service } = await setup((url, init) => authorJsonFetch(url, init, fetcher))
  const errors = ['Online strategies are temporarily unavailable. Retry later. Local tracking and saved sessions are still available.',
    'Could not reach online strategies. Retry later. Local tracking and saved sessions are still available.',
    'Could not reach online strategies. Retry later. Local tracking and saved sessions are still available.']
  for (let i = 0; i < errors.length; i++) {
    expect(await service.handle({ action: 'read', path: '/web/v2/strategies?limit=20' }))
      .toEqual({ ok: false, error: errors[i] })
    expect(fetcher).toHaveBeenCalledTimes(i + 1)
  }
})
it('logs the status of a failed public list read without search terms or response bodies', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fetcher = vi.fn().mockResolvedValue(new Response('private response', { status: 502 }))
  const record = vi.fn()
  const { service } = await setup((url, init) => authorJsonFetch(url, init, fetcher), origin, record)
  expect(await service.handle({ action: 'read', path: '/web/v2/strategies?search=private' }))
    .toEqual({ ok: false, error: 'Could not load the public strategy data. Refresh and retry.' })
  expect(warning.mock.calls).toEqual([['[Strategy Browser] List request failed with HTTP %d', 502]])
  expect(record.mock.calls).toEqual([[502]])
})
it('distinguishes confirmed missing strategies from proxy errors and transport failures', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found', field: 'strategy_id', reason: 'unavailable' }), { status: 404 }))
    .mockResolvedValueOnce(new Response('Missing gateway route', { status: 404 }))
    .mockRejectedValueOnce(new TypeError('network unavailable'))
  const { service } = await setup((url, init) => authorJsonFetch(url, init, fetcher))
  const read = () => service.handle({ action: 'read-duplicate-description', path: '/web/v2/strategies/11111111-1111-4111-8111-111111111111' })
  expect(await read()).toMatchObject({ ok: false, status: 404 })
  expect(await read()).not.toHaveProperty('status')
  expect(await read()).toMatchObject({ ok: false, status: 0 })
})
it.each(['headers', 'body'] as const)('bounds a hanging continuation version response at the %s stage, then retries without changing endpoints', async stage => {
  const fetcher = vi.fn(async (_url: string, init: RequestInit): Promise<Response> => {
    const signal = init.signal!
    if (stage === 'headers') return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    return new Response(new ReadableStream<Uint8Array>({ start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
    } }))
  })
  const { service, vault, clipboard } = await setup((url, init) => authorJsonFetch(url, init, fetcher as typeof fetch))
  const storage = vi.spyOn(vault, 'discardInterrupted')
  vi.useFakeTimers()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(delay => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('private timeout detail', 'TimeoutError')), delay)
    return controller.signal
  })
  const path = '/web/v2/strategies/' + randomUUID()
  let completed = false
  const pending = service.handle({ action: 'read', path }).then(r => { completed = true; return r })
  await vi.advanceTimersByTimeAsync(9999)
  expect(completed).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(await pending).toEqual({ ok: false,
    error: 'Could not reach online strategies. Retry later. Local tracking and saved sessions are still available.' })
  expect(timeout).toHaveBeenCalledWith(10_000)
  expect(await service.handle({ action: 'available' })).toEqual({ ok: true, value: true })
  fetcher.mockResolvedValueOnce(new Response('{"schema_version":2}'))
  expect(await service.handle({ action: 'read', path })).toEqual({ ok: true, value: { schema_version: 2 } })
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([origin + path, origin + path])
  expect(storage).not.toHaveBeenCalled(); expect(clipboard).not.toHaveBeenCalled()
})
it('accepts only closed error envelopes and never relays their explanatory text', async () => {
  for (const body of [
    { error: 'handoff_expired', private_secret: 'private detail' },
    { error: 'handoff_expired', message: { text: 'private detail' } },
    { error: 'handoff_expired', message: 'x'.repeat(1025) },
    ['handoff_expired'],
  ]) {
    await expect(authorJsonFetch(origin, {}, vi.fn(async () => new Response(JSON.stringify(body), { status: 410 })) as typeof fetch))
      .rejects.toMatchObject({ terminal: false, code: undefined,
        message: 'The author request could not be completed. Check its status or retry later.' })
  }
  const { service } = await setup((url, init) => authorJsonFetch(url, init,
    vi.fn(async () => new Response(JSON.stringify({ error: 'online_strategies_temporarily_unavailable', message: 'private detail' }), { status: 503 })) as typeof fetch))
  expect(await service.handle({ action: 'state' })).toEqual({ ok: false,
    error: 'Online strategies are temporarily unavailable. Retry later. Local tracking and saved sessions are still available.' })
})
it('treats inherited error-map keys as unknown author errors', async () => {
  for (const code of ['constructor', '__proto__', 'toString', 'valueOf']) {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: code }), { status: 400 }))
    const { service } = await setup((url, init) => authorJsonFetch(url, init, fetcher as typeof fetch))
    expect(await service.handle({ action: 'state' })).toEqual({ ok: false,
      error: 'The author request could not be completed. Check its status or retry later.' })
  }
})
const epoch = randomUUID(), registration = randomUUID()
async function setup(exchange?: (url: string, init: RequestInit) => Promise<unknown>, serviceOrigin: string | null = origin, recordListFailure?: (status: number) => void) {
  const directory = await mkdtemp(join(tmpdir(), 'wl-author-exchange-'))
  directories.push(directory)
  const requests: { url: string; init: RequestInit }[] = []
  const requestId = randomUUID()
  let clientId = '', secret = '', consumption = ''
  const clipboard = vi.fn<() => string | Promise<string>>(() => randomBytes(32).toString('base64url'))
  const vault = new AuthorHandoffVault(directory, { isEncryptionAvailable: () => true,
    encryptString: (v) => Buffer.from(v), decryptString: (v) => v.toString() })
  const service = new AuthorHandoffService({ origin: serviceOrigin, vault, readClipboard: clipboard, recordListFailure,
    exchange: async (url, init) => {
      requests.push({ url, init })
      if (exchange) return exchange(url, init)
      const body = init.body ? JSON.parse(init.body as string) : null
      if (url.endsWith('/state')) return { schema_version: 1, epoch, author_actions_available: true }
      if (url === serviceOrigin + '/desktop/v1/author-handoffs' && init.method === 'POST') { clientId = body.client_request_id; return { request_id: requestId, expires_at: new Date(Date.now() + 600000).toISOString() } }
      if (init.method === 'DELETE') return { request_id: requestId, status: 'cancelled' }
      if (url.endsWith('/status')) return { request_id: requestId, epoch, status: 'confirmed', expires_at: new Date().toISOString(), outcome: { status: 'recovered' } }
      secret = (init.headers as Record<string, string>).Authorization
      consumption = body.consumption_id
      return { schema_version: 1, request_id: requestId, client_request_id: clientId, epoch,
        outcome: { status: 'recovered' }, registrations: [{ registration_id: registration, name: 'Example', status: 'active' }] }
    } })
  return { service, vault, requests, clipboard, requestId, secrets: () => ({ secret, consumption }) }
}
it('matches the shared exact server method/path contract for all five author routes', async () => {
  const f = await setup(), c = context()
  expect((await f.service.handle({ action: 'state' })).ok).toBe(true)
  expect((await f.service.handle({ action: 'activate', context: c })).ok).toBe(true)
  const prepared = await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  expect(f.requests[1].url).toBe(origin + authorRoutes[1].path)
  expect(prepared.ok).toBe(true)
  expect((await f.service.handle({ action: 'status', context: c, requestId: f.requestId })).ok).toBe(true)
  expect((await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })).ok).toBe(true)
  expect((await f.service.handle({ action: 'accept', context: c, requestId: f.requestId })).ok).toBe(true)
  const cancelled = await setup(), other = context()
  await cancelled.service.handle({ action: 'activate', context: other })
  expect((await cancelled.service.handle({ action: 'prepare', context: other, operation: { kind: 'recovery', intent: null } })).ok).toBe(true)
  expect((await cancelled.service.handle({ action: 'cancel', context: other, requestId: cancelled.requestId })).ok).toBe(true)
  const seen = new Set([f, cancelled].flatMap(test => test.requests.map(({ url, init }) => {
    expect(new URL(url).origin).toBe(origin)
    expect(new URL(url).search).toBe('')
    return init.method + ' ' + new URL(url).pathname.replace(test.requestId, '{requestId}')
  })))
  expect([...seen].sort()).toEqual(authorRoutes.map(route => route.method + ' ' + route.path).sort())
})
it('enables only explicit loopback fixtures in unpackaged development', () => {
  const resolve = (reviewOrigin?: string, development = true) => authorServiceOrigin({ packaged: false, development, reviewOrigin })
  expect(resolve(origin)).toBe(origin)
  for (const raw of [undefined, '', 'invalid', PRODUCTION_STRATEGY_API_ORIGIN, 'https://wledger.richardpruett.com',
    'http://localhost:43181', 'http://127.0.0.1', 'https://127.0.0.1:43181',
    'http://127.0.0.1:43181/path', 'http://x@127.0.0.1:43181', origin + '?x=1', origin + '#x'])
    expect(resolve(raw)).toBeNull()
  expect(resolve(origin, false)).toBeNull()
})
it('pins packaged author and public-read endpoints even if development or environment overrides are supplied', async () => {
  for (const development of [false, true]) {
    for (const reviewOrigin of [undefined, origin, 'https://evil.invalid', 'invalid']) {
      const resolved = authorServiceOrigin({ packaged: true, development, reviewOrigin })
      expect(resolved).toBe(PRODUCTION_STRATEGY_API_ORIGIN)
      const f = await setup(async () => ({}), resolved)
      expect(await f.service.handle({ action: 'available' })).toEqual({ ok: true, value: true })
      await f.service.handle({ action: 'read', path: '/web/v2/strategies?limit=20' })
      await f.service.handle({ action: 'state' })
      expect(f.requests.map(r => r.url)).toEqual([
        PRODUCTION_STRATEGY_API_ORIGIN + '/web/v2/strategies?limit=20',
        PRODUCTION_STRATEGY_API_ORIGIN + '/desktop/v1/author-handoffs/state',
      ])
      await f.service.handle({ action: 'read', path: origin + '/web/v2/strategies' })
      await f.service.handle({ action: 'read', path: '/strategies' })
      expect(f.requests).toHaveLength(2)
    }
  }
})
it('does not contact a service when unpackaged review is not enabled', async () => {
  const f = await setup(undefined, authorServiceOrigin({ packaged: false, development: true, reviewOrigin: undefined }))
  expect(await f.service.handle({ action: 'available' })).toEqual({ ok: true, value: false })
  expect((await f.service.handle({ action: 'read', path: '/web/v2/strategies' })).ok).toBe(false)
  expect((await f.service.handle({ action: 'state' })).ok).toBe(false)
  expect(f.requests).toHaveLength(0)
})
it('exchanges private confirmation only in main, validates correlation, and reuses consumption ID', async () => {
  const f = await setup(), c = context()
  await f.service.handle({ action: 'activate', context: c })
  const prepared = await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  expect(prepared.ok).toBe(true)
  expect(f.clipboard).not.toHaveBeenCalled()
  const status = await f.service.handle({ action: 'status', context: c, requestId: f.requestId })
  expect(JSON.stringify(status)).not.toContain('registrations')
  const receipt = await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })
  expect(receipt.ok).toBe(true)
  expect(JSON.stringify(receipt)).toContain('Example')
  const secrets = f.secrets()
  expect(JSON.stringify(receipt)).not.toContain(secrets.secret)
  expect(JSON.stringify(receipt)).not.toContain(secrets.consumption)
  const clipboardReads = f.clipboard.mock.calls.length
  expect((await f.service.handle({ action: 'accept', context: c, requestId: f.requestId })).ok).toBe(true)
  expect(f.clipboard).toHaveBeenCalledTimes(clipboardReads)
  expect(f.secrets()).toEqual(secrets)
  await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })
  expect(f.secrets()).toEqual(secrets)
  const created = JSON.parse(f.requests[0].init.body as string)
  expect(created.reader_secret_hash).toBe(createHash('sha256').update('WL-AUTHOR-READER/1\0').update(Buffer.from(secrets.secret.slice(8), 'base64url')).digest('hex'))
})
it('rejects unknown receipt fields and masks even secret-bearing upstream exceptions', async () => {
  let clientId = ''
  const requestId = randomUUID()
  const f = await setup(async (url, init) => {
    if (url === origin + '/desktop/v1/author-handoffs' && init.method === 'POST') { clientId = JSON.parse(init.body as string).client_request_id; return { request_id: requestId, expires_at: new Date().toISOString() } }
    return { schema_version: 1, request_id: requestId, client_request_id: clientId, epoch,
      outcome: { status: 'recovered' }, registrations: [], reader_secret: 'must-not-escape' }
  }), c = context()
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  const r = await f.service.handle({ action: 'paste', context: c, requestId })
  expect(r.ok).toBe(false)
  expect(JSON.stringify(r)).not.toContain('must-not-escape')
  const bad = await setup(async () => { throw new Error('Handoff very-private-secret') })
  const failed = await bad.service.handle({ action: 'state' })
  expect(JSON.stringify(failed)).not.toContain('very-private-secret')
})
it('does not read the clipboard or deliver a receipt after an operation change', async () => {
  const f = await setup(), c = context()
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  await f.service.handle({ action: 'activate', context: context() })
  expect((await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })).ok).toBe(false)
  expect(f.clipboard).not.toHaveBeenCalled()
  expect(f.requests.some((r) => r.init.method === 'DELETE')).toBe(true)
})
it('waits for an asynchronous private clipboard read before consuming the exact token', async () => {
  const f = await setup(), c = context(), token = randomBytes(32).toString('base64url')
  let resolve!: (value: string) => void
  f.clipboard.mockImplementationOnce(() => new Promise<string>(done => { resolve = done }))
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  const pending = f.service.handle({ action: 'paste', context: c, requestId: f.requestId })
  expect(f.clipboard).toHaveBeenCalledTimes(1)
  expect(f.requests).toHaveLength(1)
  resolve('  ' + token + '\n')
  expect((await pending).ok).toBe(true)
  expect(JSON.parse(f.requests[1].init.body as string).completion_token).toBe(token)
})
it.each(['', 'ordinary copied notes', 'a'.repeat(42), 'a'.repeat(44), '!'.repeat(43), 'A'.repeat(42) + 'B'])(
  'rejects clipboard text with invalid code format locally, without consuming or sending it (%s)', async text => {
    const f = await setup(), c = context()
    await f.service.handle({ action: 'activate', context: c })
    await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
    const before = f.requests.length
    const consume = vi.spyOn(f.vault, 'consume')
    f.clipboard.mockReturnValueOnce(text)
    expect(await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })).toEqual({ ok: false,
      error: "Your clipboard doesn't hold a code. Copy it from Discord first." })
    expect(f.requests).toHaveLength(before)
    expect(consume).not.toHaveBeenCalled()
    expect(f.clipboard).toHaveBeenCalledTimes(1)
    expect((await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })).ok).toBe(true)
    expect(f.requests).toHaveLength(before + 1)
  }
)
it('masks a rejected clipboard read and keeps the same pending request retryable', async () => {
  const f = await setup(), c = context()
  f.clipboard.mockRejectedValueOnce(new Error('OS error with private clipboard detail'))
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  expect(await f.service.handle({ action: 'paste', context: c, requestId: f.requestId }))
    .toEqual({ ok: false, error: 'Author confirmation could not be completed. Check the selected operation and try again.' })
  expect(f.requests).toHaveLength(1)
  expect((await f.service.handle({ action: 'paste', context: c, requestId: f.requestId })).ok).toBe(true)
  expect(f.requests).toHaveLength(2)
})
it.each(['other-session', 'dismissal', 'deactivation', 'away-and-back'] as const)(
  'refuses a delayed clipboard token after %s without any consume request', async transition => {
    const f = await setup(), c = context()
    let resolve!: (value: string) => void
    f.clipboard.mockImplementationOnce(() => new Promise<string>(done => { resolve = done }))
    await f.service.handle({ action: 'activate', context: c })
    await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
    const pending = f.service.handle({ action: 'paste', context: c, requestId: f.requestId })
    if (transition === 'dismissal')
      await f.service.handle({ action: 'cancel', context: c, requestId: f.requestId })
    else {
      await f.service.handle({ action: 'activate', context: transition === 'deactivation' ? null : context() })
      if (transition === 'away-and-back') await f.service.handle({ action: 'activate', context: c })
    }
    resolve(randomBytes(32).toString('base64url'))
    expect((await pending).ok).toBe(false)
    expect(f.requests.some(request => request.url.endsWith('/consume'))).toBe(false)
  },
)
it('refuses a delayed clipboard token after the pending confirmation expires locally', async () => {
  vi.useFakeTimers()
  const f = await setup(), c = context()
  let resolve!: (value: string) => void
  f.clipboard.mockImplementationOnce(() => new Promise<string>(done => { resolve = done }))
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  const pending = f.service.handle({ action: 'paste', context: c, requestId: f.requestId })
  await vi.advanceTimersByTimeAsync(15 * 60_000)
  resolve(randomBytes(32).toString('base64url'))
  expect((await pending).ok).toBe(false)
  expect(f.requests.some(request => request.url.endsWith('/consume'))).toBe(false)
})
it('rejects a delayed successful exchange after activation changed', async () => {
  let release!: (v: unknown) => void, clientId = ''
  const requestId = randomUUID()
  const f = await setup(async (url, init) => {
    if (url === origin + '/desktop/v1/author-handoffs' && init.method === 'POST') { clientId = JSON.parse(init.body as string).client_request_id; return { request_id: requestId, expires_at: new Date().toISOString() } }
    if (init.method === 'DELETE') return { request_id: requestId, status: 'cancelled' }
    return new Promise((resolve) => { release = resolve })
  }), c = context()
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  const pending = f.service.handle({ action: 'paste', context: c, requestId })
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  const activated = f.service.handle({ action: 'activate', context: context() })
  release({ schema_version: 1, request_id: requestId, client_request_id: clientId, epoch,
    outcome: { status: 'recovered' }, registrations: [{ registration_id: registration, name: 'Example', status: 'active' }] })
  expect((await pending).ok).toBe(false)
  expect((await activated).ok).toBe(true)
})
it('retries an ambiguous create with the same correlation, and frees unbound local slots on change', async () => {
  const f = await setup(async () => { throw new Error('offline') }), c = context()
  await f.service.handle({ action: 'activate', context: c })
  const prepare = () => f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  await prepare(); await prepare()
  expect(f.requests[0].init.body).toBe(f.requests[1].init.body)
  for (let i = 0; i < 4; i++) {
    const next = context()
    await f.service.handle({ action: 'activate', context: next })
    await f.service.handle({ action: 'prepare', context: next, operation: { kind: 'recovery', intent: null } })
  }
  expect(f.requests).toHaveLength(6)
})
it.each([false, true])('refuses the obsolete publication IPC without selected-session binding (confirmation %s)', async confirmation => {
  const f = await setup(), c = context()
  await f.service.handle({ action: 'activate', context: c })
  const input = { action: 'publication', context: c, confirmation,
    core: JSON.stringify([4, 0, null, null, null, null, null, null, null, null, null, null]),
    metadata: { author: { name: 'Example', registration_id: null }, expected_revision: null, confirmation_request_id: null } }
  const result = await f.service.handle(input)
  expect(result.ok).toBe(false)
  expect(result).not.toHaveProperty('value.token')
  expect(f.requests).toHaveLength(0)
  expect(f.clipboard).not.toHaveBeenCalled()
})
it('bounds streaming responses and rejects redirects without leaking upstream errors', async () => {
  const f = vi.fn(async (_url, init) => {
    expect(init.redirect).toBe('error')
    expect(init.credentials).toBe('omit')
    return new Response('"' + 'x'.repeat(16385) + '"')
  })
  await expect(authorJsonFetch(origin, {}, f as typeof fetch)).rejects.toThrow('Oversized')
  await expect(authorJsonFetch(origin, {}, vi.fn(async () => new Response('{"error":"private-secret"}', { status: 500 })) as typeof fetch))
    .rejects.toThrow('could not be completed')
})
it.each([[1, '1 minute'], [61, '2 minutes'], [7200, '120 minutes'], [86400, '1440 minutes']])(
  'shows the bounded server retry delay (%s seconds) without upstream message text', async (seconds, duration) => {
    const response = vi.fn(async () => new Response(JSON.stringify({
      error: 'author_rate_limited', message: 'untrusted server detail',
    }), { status: 429, headers: { 'Retry-After': String(seconds) } }))
    await expect(authorJsonFetch(origin, {}, response as typeof fetch)).rejects.toMatchObject({
      code: 'author_rate_limited', status: 429, terminal: false, retryAfterSeconds: seconds,
      message: `Too many sharing requests. Try again in ${duration}.`,
    })
  })
it.each(['private-token', '-1', '0', '99999999', '1.5', ''])('rejects an invalid retry time without echoing it: %s', async value => {
  const response = vi.fn(async () => new Response('not JSON', { status: 429, headers: { 'Retry-After': value } }))
  await expect(authorJsonFetch(origin, {}, response as typeof fetch)).rejects.toMatchObject({
    terminal: false, status: 429,
    message: 'Too many sharing requests. The server did not provide a retry time; try again later.',
  })
})
it('keeps retry timing for a public strategy read and explains pending name requests', async () => {
  const fetcher = vi.fn(async () => new Response('{"error":"author_rate_limited"}', {
    status: 429, headers: { 'Retry-After': '91' },
  }))
  const { service } = await setup((url, init) => authorJsonFetch(url, init, fetcher))
  expect(await service.handle({ action: 'read', path: '/web/v2/strategies' }))
    .toEqual({ ok: false, error: 'Too many strategy requests. Try again in 2 minutes.' })
  const response = vi.fn(async () => new Response('{"error":"author_pending_limit"}', {
    status: 429, headers: { 'Retry-After': '580' },
  }))
  await expect(authorJsonFetch(origin, {}, response as typeof fetch))
    .rejects.toThrow('Two name requests are still open. Finish one, or try again in 10 minutes.')
})
it('keeps presentation preferences closed and selected management scope canonical', () => {
  expect(parseAuthorPreferences(undefined)).toEqual(emptyAuthorPreferences())
  expect(() => parseAuthorPreferences({ ...emptyAuthorPreferences(), readerSecret: 'no' })).toThrow()
  const prefs = { schemaVersion: 1, registrations: [{ registrationId: registration, name: 'Example', epoch, confirmed: true }], defaultRegistrationId: registration }
  expect(parseAuthorPreferences(JSON.parse(JSON.stringify(prefs)))).toEqual(prefs)
  const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222'
  expect(validateAuthorManagement({ kind: 'reassignment', intent: { registration_id: registration, scope: { kind: 'selected', strategy_ids: [b, a] } } }))
    .toEqual({ kind: 'reassignment', intent: { registration_id: registration, scope: { kind: 'selected', strategy_ids: [a, b] } } })
  expect(() => validateAuthorManagement({ kind: 'reassignment', intent: { registration_id: registration, scope: { kind: 'selected', strategy_ids: [a, a] } } })).toThrow()
})

it('reconciles interrupted confirmations across service restarts without rotating installation identity', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wl-author-restart-'))
  directories.push(directory)
  const protection = { isEncryptionAvailable: () => true,
    encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }
  const ids: string[] = [], installs: string[] = [], cancelled: string[] = []
  const exchange = async (url: string, init: RequestInit) => {
    if (init.method === 'DELETE') {
      const requestId = url.split('/').at(-1)!
      expect((init.headers as Record<string, string>).Authorization).toMatch(/^Handoff /)
      cancelled.push(requestId)
      return { request_id: requestId, status: 'cancelled' }
    }
    const body = JSON.parse(init.body as string), requestId = randomUUID()
    installs.push(body.installation_id); ids.push(requestId)
    return { request_id: requestId, expires_at: new Date(Date.now() + 600000).toISOString() }
  }
  for (let launch = 0; launch < 4; launch++) {
    const service = new AuthorHandoffService({ origin,
      vault: new AuthorHandoffVault(directory, protection), readClipboard: () => '', exchange })
    const c = context()
    expect((await service.handle({ action: 'activate', context: c })).ok).toBe(true)
    expect((await service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })).ok).toBe(true)
  }
  expect(new Set(installs).size).toBe(1)
  expect(cancelled).toEqual(ids.slice(0, -1))
})

it.each(['expired', 'offline'])('dismisses a %s request and prepares a fresh correlation', async (failure) => {
  const created: string[] = []
  let requestId = randomUUID()
  const f = await setup(async (url, init) => {
    if (init.method === 'DELETE') {
      if (failure === 'expired') throw new AuthorExchangeError('Expired', true)
      throw new Error('network unavailable')
    }
    if (url === origin + '/desktop/v1/author-handoffs' && init.method === 'POST') {
      created.push(JSON.parse(init.body as string).client_request_id)
      return { request_id: requestId, expires_at: new Date().toISOString() }
    }
    throw new Error('Old request must not be polled')
  }), c = context()
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  const closed = await f.service.handle({ action: 'cancel', context: c, requestId })
  expect(closed.ok).toBe(failure === 'expired')
  if (!closed.ok) expect(closed.error).toContain('Closed locally')
  expect((await f.service.handle({ action: 'status', context: c, requestId })).ok).toBe(false)
  requestId = randomUUID()
  const next = context()
  await f.service.handle({ action: 'activate', context: next })
  expect((await f.service.handle({ action: 'prepare', context: next, operation: { kind: 'recovery', intent: null } })).ok).toBe(true)
  expect(created).toHaveLength(2)
  expect(created[1]).not.toBe(created[0])
})

it('reads evidence for an exact frozen entry through the public bridge', async () => {
  const f = await setup(async () => ({}))
  const path = '/web/v2/retrospectives/' + randomUUID() + '/strategies/' + randomUUID() + '/evidence'
  expect((await f.service.handle({ action: 'read', path })).ok).toBe(true)
  expect((await f.service.handle({ action: 'read', path: path + '/extra' })).ok).toBe(false)
  expect(f.requests).toHaveLength(1)
})

it('explains when a private confirmation was already used', async () => {
  const response = async () => new Response(JSON.stringify({ error: 'confirmation_replayed' }), { status: 400 })
  await expect(authorJsonFetch(origin, {}, response as typeof fetch)).rejects.toThrow(/already used/)
})

it('marks actual HTTP expiry as terminal while leaving transient failures retryable', async () => {
  for (const [status, code, terminal] of [[410, 'handoff_expired', true], [404, 'handoff_unavailable', true], [503, 'author_service_unavailable', false]] as const) {
    const response = async () => new Response(JSON.stringify({ error: code }), { status })
    await expect(authorJsonFetch(origin, {}, response as typeof fetch)).rejects.toMatchObject({ terminal })
  }
})

it('closing invalidates a receipt already in flight even when remote cancellation fails', async () => {
  let release!: (value: unknown) => void, clientId = ''
  const requestId = randomUUID()
  const f = await setup(async (url, init) => {
    if (url === origin + '/desktop/v1/author-handoffs' && init.method === 'POST') {
      clientId = JSON.parse(init.body as string).client_request_id
      return { request_id: requestId, expires_at: new Date().toISOString() }
    }
    if (init.method === 'DELETE') throw new Error('offline')
    return new Promise((resolve) => { release = resolve })
  }), c = context()
  await f.service.handle({ action: 'activate', context: c })
  await f.service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  const receipt = f.service.handle({ action: 'paste', context: c, requestId })
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  const closed = f.service.handle({ action: 'cancel', context: c, requestId })
  await Promise.resolve()
  release({ schema_version: 1, request_id: requestId, client_request_id: clientId, epoch,
    outcome: { status: 'recovered' }, registrations: [{ registration_id: registration, name: 'Example', status: 'active' }] })
  expect((await receipt).ok).toBe(false)
  expect((await closed).ok).toBe(false)
  expect((await f.service.handle({ action: 'accept', context: c, requestId })).ok).toBe(false)
})

it('startup discards two unbound interrupted requests and tolerates unavailable remote cancellation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wl-author-unbound-restart-'))
  directories.push(directory)
  const protection = { isEncryptionAvailable: () => true,
    encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }
  const old = new AuthorHandoffVault(directory, protection)
  const first = await old.prepare('old', randomUUID())
  await old.prepare('old', randomUUID())
  await old.bind(first.client_request_id, randomUUID())
  const calls: string[] = []
  const service = new AuthorHandoffService({ origin, vault: new AuthorHandoffVault(directory, protection),
    readClipboard: () => '', exchange: async (_url, init) => {
      calls.push(init.method!)
      if (init.method === 'DELETE') throw new AuthorExchangeError('Expired', true)
      const body = JSON.parse(init.body as string)
      expect(body.installation_id).toBe(first.installation_id)
      expect(body.client_request_id).not.toBe(first.client_request_id)
      return { request_id: randomUUID(), expires_at: new Date().toISOString() }
    } })
  const c = context()
  await service.handle({ action: 'activate', context: c })
  expect((await service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })).ok).toBe(true)
  expect(calls).toEqual(['DELETE', 'POST'])
})

it.each(['unavailable', 'corrupt'])('cannot bypass %s protected storage through obsolete publication IPC', async (failure) => {
  const directory = await mkdtemp(join(tmpdir(), 'wl-author-storage-'))
  directories.push(directory)
  const file = join(directory, 'author-handoffs.enc')
  const corrupt = Buffer.from('unreadable protected storage')
  if (failure === 'corrupt') await writeFile(file, corrupt)
  const protection = { isEncryptionAvailable: vi.fn(() => failure !== 'unavailable'),
    encryptString: vi.fn((v: string) => Buffer.from(v)), decryptString: vi.fn((v: Buffer) => v.toString()) }
  const exchange = vi.fn(async () => { throw new Error('Must not contact server') })
  const service = new AuthorHandoffService({ origin, vault: new AuthorHandoffVault(directory, protection),
    readClipboard: () => '', exchange })
  let c = context()
  const publication = (confirmation: boolean) => service.handle({ action: 'publication', context: c, confirmation,
    core: JSON.stringify([4, 0, null, null, null, null, null, null, null, null, null, null]),
    metadata: { author: { name: 'Example', registration_id: null }, expected_revision: null, confirmation_request_id: null } })
  expect((await service.handle({ action: 'activate', context: c })).ok).toBe(true)
  expect((await publication(false)).ok).toBe(false)
  expect(protection.isEncryptionAvailable).not.toHaveBeenCalled()
  expect((await publication(true)).ok).toBe(false)
  expect((await service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })).ok).toBe(false)
  const old = c
  c = context()
  expect((await service.handle({ action: 'activate', context: c })).ok).toBe(true)
  expect((await publication(false)).ok).toBe(false)
  expect((await service.handle({ action: 'prepare', context: old, operation: { kind: 'recovery', intent: null } })).ok).toBe(false)
  expect((await service.handle({ action: 'activate', context: null })).ok).toBe(true)
  expect((await publication(false)).ok).toBe(false)
  expect(exchange).not.toHaveBeenCalled()
  expect(protection.encryptString).not.toHaveBeenCalled()
  if (failure === 'corrupt') expect(await readFile(file)).toEqual(corrupt)
})

it('does not block session activation or revive an old operation while startup cleanup is pending', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wl-author-delayed-storage-'))
  directories.push(directory)
  const protection = { isEncryptionAvailable: () => true,
    encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }
  const vault = new AuthorHandoffVault(directory, protection)
  const old = await vault.prepare('prior process', randomUUID()), requestId = randomUUID()
  await vault.bind(old.client_request_id, requestId)
  let release!: (value: unknown) => void
  const exchange = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === 'DELETE') return new Promise((resolve) => { release = resolve })
    throw new Error('Stale operation must not create a request')
  })
  const service = new AuthorHandoffService({ origin, vault, exchange, readClipboard: () => '' })
  const c = context()
  await service.handle({ action: 'activate', context: c })
  const pending = service.handle({ action: 'prepare', context: c, operation: { kind: 'recovery', intent: null } })
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  const next = context()
  expect((await service.handle({ action: 'activate', context: next })).ok).toBe(true)
  expect((await service.handle({ action: 'publication', context: next, confirmation: false,
    core: JSON.stringify([4, 0, null, null, null, null, null, null, null, null, null, null]),
    metadata: { author: { name: 'Example', registration_id: null }, expected_revision: null, confirmation_request_id: null } })).ok).toBe(false)
  release({ request_id: requestId, status: 'cancelled' })
  expect((await pending).ok).toBe(false)
  expect(exchange).toHaveBeenCalledTimes(1)
})
