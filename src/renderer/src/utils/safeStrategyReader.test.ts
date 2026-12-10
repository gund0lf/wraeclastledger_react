import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from './__fixtures__/safe-strategy-v2.json'
import { authorSummaryDisplay } from '../../../shared/publicAuthorSummary'
import { parseSafeDetail } from '../../../shared/safeStrategy'
import { SafeBrowserRequests, SafeStrategyReader, safeDetailPath } from './safeStrategyReader'

const generation = '88888888-8888-4888-8888-888888888888'
const detail = () => parseSafeDetail(fixture.detail)
const page = (frozen = false) => ({ schema_version: 2, scope: frozen ? 'frozen' : 'current',
  snapshot_key: frozen ? fixture.snapshot : null, read_version: fixture.row.read_version,
  total: 1, limit: 20, sort: frozen ? 'score' : 'activity', order: 'desc', next_cursor: null,
  strategies: [frozen ? { ...fixture.row, scope: 'frozen', snapshot_key: fixture.snapshot, snapshot_schema_version: 1 } : fixture.row] })
const listPath = (frozen = false) => frozen
  ? `/web/v2/retrospectives/${fixture.snapshot}/strategies?limit=20` : '/web/v2/strategies?limit=20'
const evidencePage = (ordinal = 1, cursor: string | null = null) => ({ schema_version: 2,
  strategy_id: fixture.row.id, revision: fixture.row.revision, read_version: fixture.row.read_version,
  runs: [{ ...fixture.run, ordinal }], next_cursor: cursor })
const deferred = <T,>() => {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
const controllers: SafeBrowserRequests[] = []
const board = (reader: SafeStrategyReader) => {
  const value = new SafeBrowserRequests(reader); controllers.push(value); return value
}
afterEach(() => { controllers.splice(0).forEach(value => value.deactivate()); vi.useRealTimers() })

describe('safe reader failures and retries', () => {
  it('can open an unnamed card from an older server without offering first naming', async () => {
    const read = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Unsupported query'), { status: 400 }))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported query'), { status: 400 }))
      .mockResolvedValueOnce({ ...fixture.detail, attribution: null })
    const card = await new SafeStrategyReader(read).detail(detail())
    expect(card.first_naming_available).toBe(false)
    expect(read.mock.calls.map(([url]) => url)).toEqual([
      safeDetailPath(card) + '?format=mixed-chisels-v1&naming=1',
      safeDetailPath(card) + '?format=rare-regex-v1&naming=1', safeDetailPath(card) + '?format=farm-profit-v2&naming=1'
    ])
  })

  it('rejects malformed or contradictory first-naming eligibility', () => {
    expect(() => parseSafeDetail({ ...fixture.detail, attribution: null, first_naming_available: 'true' })).toThrow()
    expect(() => parseSafeDetail({ ...fixture.detail, first_naming_available: true })).toThrow()
  })
  it('keeps the open card mounted across timer ticks and an already pending background refresh', async () => {
    vi.useFakeTimers()
    const pending = deferred<unknown>()
    const read = vi.fn().mockResolvedValueOnce(page()).mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(fixture.detail).mockResolvedValue(page())
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    await vi.advanceTimersByTimeAsync(300_000)
    await controller.expand(fixture.row.id)
    const opened = controller.getSnapshot().detail
    expect(opened?.id).toBe(fixture.row.id)
    pending.resolve({ ...page(), total: 0, strategies: [] }); await flush()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(controller.getSnapshot().detail).toBe(opened)
    expect(read).toHaveBeenCalledTimes(3)
    await controller.expand(null)
    await vi.advanceTimersByTimeAsync(300_000)
    expect(read).toHaveBeenCalledTimes(4)
  })
  it('reads only the settled live filters and cancels pending reads on exit or refresh', async () => {
    vi.useFakeTimers()
    const read = vi.fn().mockResolvedValue(page())
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    expect(read).toHaveBeenCalledTimes(1)
    for (const group of ['solo', 'all', 'solo']) {
      controller.activate(listPath() + '&group=' + group)
      await vi.advanceTimersByTimeAsync(60)
    }
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(180)
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenLastCalledWith(listPath() + '&group=solo')
    controller.activate(listPath()); await controller.refresh()
    await vi.advanceTimersByTimeAsync(250)
    expect(read).toHaveBeenCalledTimes(3)
    controller.activate(listPath() + '&group=group'); controller.deactivate()
    await vi.advanceTimersByTimeAsync(250)
    expect(read).toHaveBeenCalledTimes(3)
  })
  it('clears a stale action warning on refresh or navigation, including late failures from the previous card', async () => {
    const controller = board(new SafeStrategyReader(async path => path === listPath() ? page() : fixture.detail))
    controller.activate(listPath()); await flush()
    await controller.expand(fixture.row.id)
    const old = controller.getSnapshot().detail!
    const changed = new Error('The strategy changed. Refresh its card to continue.')
    controller.reportActionError(old, changed)
    expect(controller.getSnapshot().error).toBe(changed.message)
    await controller.refresh(); await flush()
    controller.reportActionError(old, changed)
    expect(controller.getSnapshot().error).toBeNull()
    const current = controller.getSnapshot().detail!
    controller.reportActionError(current, changed)
    expect(controller.getSnapshot().error).toBe(changed.message)
    await controller.expand(null)
    controller.reportActionError(current, changed)
    expect(controller.getSnapshot().error).toBeNull()
  })
  it.each([false, true])('retries list and detail failures only in the requested scope (frozen=%s)', async frozen => {
    const read = vi.fn<((path: string) => Promise<unknown>)>()
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce(page(frozen))
      .mockRejectedValueOnce(new Error('Unavailable detail'))
      .mockResolvedValueOnce(frozen ? fixture.frozen : fixture.detail)
    const controller = board(new SafeStrategyReader(read)), path = listPath(frozen)
    controller.activate(path); await flush()
    expect(controller.getSnapshot()).toMatchObject({ loading: false, page: null, detail: null, error: 'Unavailable' })
    await controller.refresh()
    expect(controller.getSnapshot()).toMatchObject({ loading: false, error: null, page: { total: 1 } })
    await controller.expand(fixture.row.id)
    expect(controller.getSnapshot()).toMatchObject({ detail: null, error: 'Unavailable detail' })
    await controller.expand(fixture.row.id)
    expect(controller.getSnapshot()).toMatchObject({ error: null, detail: { scope: frozen ? 'frozen' : 'current' } })
    const target = safeDetailPath(frozen ? parseSafeDetail(fixture.frozen) : detail()) + '?format=mixed-chisels-v1&naming=1'
    expect(read.mock.calls.map(([url]) => url)).toEqual([path, path, target, target])
  })

  it('retries the catalogue after failure without substituting current results', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce({ schema_version: 2, snapshots: [] })
    const reader = new SafeStrategyReader(read)
    await expect(reader.catalogue()).rejects.toThrow('Unavailable')
    await expect(reader.catalogue()).resolves.toEqual([])
    expect(read.mock.calls).toEqual([['/web/v2/retrospectives'], ['/web/v2/retrospectives']])
  })

  it('rejects a malformed successful page, then accepts a clean retry without keeping private fields', async () => {
    const read = vi.fn().mockResolvedValueOnce({ ...page(), raw_export: 'must-not-display' }).mockResolvedValueOnce(page())
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    expect(controller.getSnapshot()).toMatchObject({ page: null, error: 'The strategy service returned an unsupported response.', loading: false })
    expect(JSON.stringify(controller.getSnapshot())).not.toContain('must-not-display')
    await controller.refresh()
    expect(controller.getSnapshot()).toMatchObject({ page: { total: 1 }, error: null })
  })

  it.each(['resolve', 'reject'] as const)('ignores a superseded list %s and its finally while the new scope is loading', async outcome => {
    const old = deferred<unknown>(), next = deferred<unknown>()
    const read = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise)
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); controller.activate(listPath(true))
    if (outcome === 'reject') old.reject(new Error('Old failure')); else old.resolve(page())
    await flush()
    expect(controller.getSnapshot()).toMatchObject({ path: listPath(true), loading: true, page: null, error: null })
    next.resolve(page(true)); await flush()
    expect(controller.getSnapshot()).toMatchObject({ loading: false, page: { scope: 'frozen' }, error: null })
  })

  it.each(['resolve', 'reject'] as const)('ignores a removed row detail %s after a refreshed list replaces it', async outcome => {
    const nextPage = deferred<unknown>(), oldDetail = deferred<unknown>()
    const read = vi.fn().mockResolvedValueOnce(page()).mockReturnValueOnce(nextPage.promise).mockReturnValueOnce(oldDetail.promise)
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    const refresh = controller.refresh()
    const expanded = controller.expand(fixture.row.id)
    nextPage.resolve({ ...page(), total: 0, strategies: [], read_version: generation }); await refresh
    if (outcome === 'reject') oldDetail.reject(new Error('Obsolete detail failure')); else oldDetail.resolve(fixture.detail)
    await expanded
    expect(controller.getSnapshot()).toMatchObject({ page: { total: 0, read_version: generation }, expanded: null, detail: null, error: null, loading: false })
  })

  it('clears a detail completed during refresh when the new list no longer contains it', async () => {
    const nextPage = deferred<unknown>()
    const read = vi.fn().mockResolvedValueOnce(page()).mockReturnValueOnce(nextPage.promise).mockResolvedValueOnce(fixture.detail)
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    const refresh = controller.refresh()
    await controller.expand(fixture.row.id)
    expect(controller.getSnapshot().detail?.id).toBe(fixture.row.id)
    nextPage.resolve({ ...page(), total: 0, strategies: [] }); await refresh
    expect(controller.getSnapshot()).toMatchObject({ expanded: null, detail: null, error: null })
  })

  it('reopens an expanded card against the new revision after refresh', async () => {
    const oldDetail = deferred<unknown>()
    const nextPage = { ...page(), read_version: generation, strategies: [{ ...fixture.row, revision: 3, read_version: generation }] }
    const read = vi.fn().mockResolvedValueOnce(page()).mockReturnValueOnce(oldDetail.promise)
      .mockResolvedValueOnce(nextPage).mockResolvedValueOnce({ ...fixture.detail, revision: 3, read_version: generation })
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    const expanded = controller.expand(fixture.row.id)
    await controller.refresh(); await flush()
    oldDetail.resolve(fixture.detail); await expanded
    expect(controller.getSnapshot()).toMatchObject({ expanded: fixture.row.id, detail: { revision: 3, read_version: generation }, error: null })
  })

  it('keeps the first page after a failed Load more and retries the same cursor', async () => {
    const first = { ...page(), next_cursor: 'cursor +/&', total: 2 }
    const secondId = '99999999-9999-4999-8999-999999999999'
    const read = vi.fn().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ ...page(), total: 2, strategies: [{ ...fixture.row, id: secondId }] })
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    await controller.more()
    expect(controller.getSnapshot()).toMatchObject({ page: { strategies: [fixture.row], next_cursor: first.next_cursor }, loading: false, error: 'Unavailable' })
    await controller.more()
    expect(controller.getSnapshot().page?.strategies.map(r => r.id)).toEqual([fixture.row.id, secondId])
    expect(controller.getSnapshot().error).toBeNull()
    expect(read.mock.calls.slice(1)).toEqual([[listPath() + '&cursor=cursor%20%2B%2F%26'], [listPath() + '&cursor=cursor%20%2B%2F%26']])
  })

  it('does not combine pages from changed generations; Refresh can start the new generation', async () => {
    const read = vi.fn().mockResolvedValueOnce({ ...page(), next_cursor: 'next', total: 2 })
      .mockResolvedValue({ ...page(), read_version: generation })
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush(); await controller.more()
    expect(controller.getSnapshot()).toMatchObject({ page: { read_version: fixture.row.read_version }, error: 'The results changed. Refresh to continue.', loading: false })
    await controller.refresh()
    expect(controller.getSnapshot()).toMatchObject({ page: { read_version: generation }, error: null })
  })

  it('stops background retries when deactivated', async () => {
    vi.useFakeTimers()
    const read = vi.fn().mockRejectedValue(new Error('Unavailable'))
    const controller = board(new SafeStrategyReader(read))
    controller.activate(listPath()); await flush()
    await vi.advanceTimersByTimeAsync(300000)
    expect(read).toHaveBeenCalledTimes(2)
    controller.deactivate(); await vi.advanceTimersByTimeAsync(600000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot()).toMatchObject({ path: null, loading: false, error: null })
  })

  it('reads every page using the older format after the first enchant request is refused', async () => {
    const read = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockRejectedValueOnce(Object.assign(new Error('Unsupported format'), {status:400}))
      .mockResolvedValueOnce(evidencePage(1, 'next')).mockResolvedValueOnce(evidencePage(2))
    const d = { ...detail(), league:'Covens', coverage:{ ...detail().coverage, run_count:2 } }
    expect(await new SafeStrategyReader(read).evidence(d)).toHaveLength(2)
    const queries = read.mock.calls.map(([path]) => new URL(path, 'https://example.invalid').searchParams)
    expect(queries.map(q => q.get('format'))).toEqual(['booked-item-costs-v1','booked-item-costs-v1','booked-item-costs-v1','booked-item-costs-v1','booked-item-costs-v1','thread-corrections-v1','farm-profit-v2','covens-enchants-v2','covens-enchants-v1','covens-enchants-v1'])
    expect(queries.map(q => q.get('cursor'))).toEqual([null,null,null,null,null,null,null,null,null,'next'])
    expect(queries.map(q => q.get('originator'))).toEqual(['1','1','1','1',null,null,null,null,null,null])
    expect(queries.map(q => q.get('chisel'))).toEqual(['3','1',null,null,null,null,null,null,null,null])
    expect(queries.map(q => q.get('rolls'))).toEqual(['1','1','1',null,null,null,null,null,null,null])
  })

  it('rejects the whole evidence pool after a later page fails and restarts its retry at page one', async () => {
    const read = vi.fn().mockResolvedValueOnce(evidencePage(1, 'next')).mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce(evidencePage(1, 'next')).mockResolvedValueOnce(evidencePage(2))
    const reader = new SafeStrategyReader(read), d = { ...detail(), coverage: { ...detail().coverage, run_count: 2 } }
    const one = reader.evidence(d), two = reader.evidence(d)
    expect(one).toBe(two)
    await expect(one).rejects.toThrow('Unavailable')
    const result = await reader.evidence(d)
    expect(result.map(r => r.ordinal)).toEqual([1, 2])
    expect(read.mock.calls[0]).toEqual(read.mock.calls[2])
    expect(read.mock.calls[1]).toEqual(read.mock.calls[3])
    expect(await reader.evidence(d)).toBe(result)
    expect(read).toHaveBeenCalledTimes(4)
  })

  it.each(['generation', 'ordinal', 'cursor', 'coverage'] as const)('rejects inconsistent %s evidence without caching it as successful', async mismatch => {
    const second = evidencePage(2)
    if (mismatch === 'generation') second.read_version = generation
    if (mismatch === 'ordinal') second.runs[0].ordinal = 1
    if (mismatch === 'cursor') second.next_cursor = 'next'
    const read = vi.fn().mockResolvedValueOnce(evidencePage(1, 'next')).mockResolvedValueOnce(second)
      .mockResolvedValueOnce({ ...evidencePage(), runs: [fixture.run, { ...fixture.run, ordinal: 2 }] })
    const reader = new SafeStrategyReader(read), d = { ...detail(), coverage: { ...detail().coverage, run_count: mismatch === 'coverage' ? 3 : 2 } }
    await expect(reader.evidence(d)).rejects.toThrow()
    await expect(reader.evidence({ ...d, coverage: { ...d.coverage, run_count: 2 } })).resolves.toHaveLength(2)
    expect(read).toHaveBeenCalledTimes(3)
  })
})

describe('public author profiles', () => {
  const totals = { strategies: 2, runs: 5, maps: 74, historical_net_divines: 0, missing_evidence: false, ambiguous_run_identity: false }
  it.each([
    { change: { runs: null, maps: null, historical_net_divines: null, ambiguous_run_identity: true }, counts: '2 strategies', caption: 'Totals hidden: some runs may be duplicates.' },
    { change: { runs: null, maps: null, historical_net_divines: null, missing_evidence: true }, counts: '2 strategies', caption: 'Totals hidden: some run details are missing.' },
    { change: { historical_net_divines: null }, counts: '2 strategies · 5 runs · 74 maps', caption: 'Wealth hidden: some runs have no recorded profit.' },
    { change: { strategies: 0, runs: 0, maps: 0 }, counts: '0 strategies · 0 runs · 0 maps', caption: 'Recorded net profit' },
    { change: { strategies: 1, runs: 1, maps: null, historical_net_divines: null }, counts: '1 strategy · 1 run', caption: 'Wealth hidden: some runs have no recorded profit.' },
  ])('shows $counts with $caption', ({ change, counts, caption }) => {
    expect(authorSummaryDisplay({ ...totals, ...change })).toMatchObject({ counts, caption })
  })
  it.each([-10, 0, 40])('keeps the recorded subtotal of %s when some run profit is missing', wealth => {
    const result = authorSummaryDisplay({ ...totals, historical_net_divines: null,
      subtotal: { runs: 5, maps: 74, priced_runs: 3, historical_net_divines: wealth } })
    expect(result.wealth).toBe(wealth)
    expect(result.counts).toBe('2 strategies · 5 runs · 74 maps')
    expect(result.caption).toContain('3 contributing runs')
  })
  const author = fixture.row.attribution.registration_id
  const summary = { schema_version: 2, author: { registration_id: author, display_name: 'Runner' },
    shared_in: [{ id: 'home', name: 'WraeclastLedger' }], league: 'covens',
    totals: { strategies: 1, runs: 1, maps: 20, historical_net_divines: -2, missing_evidence: false, ambiguous_run_identity: false } }

  it('uses the server total and verifies the league and registration', async () => {
    const read = vi.fn().mockResolvedValue(summary)
    const reader = new SafeStrategyReader(read)
    expect(await reader.authorSummary(author, 'Covens')).toEqual(summary)
    expect(read).toHaveBeenCalledWith('/web/v2/strategies?author=' + author + '&summary=author&league=Covens')
    await expect(reader.authorSummary(generation, 'Covens')).rejects.toThrow()
    await expect(reader.authorSummary(author, '')).rejects.toThrow()
  })

  it('preserves unknown totals and rejects a numeric total with ambiguous evidence', async () => {
    const incomplete = { ...summary.totals, runs: null, maps: null, historical_net_divines: null, ambiguous_run_identity: true }
    const read = vi.fn().mockResolvedValue({ ...summary, totals: incomplete })
    const reader = new SafeStrategyReader(read)
    expect((await reader.authorSummary(author, 'Covens')).totals.maps).toBeNull()
    read.mockResolvedValue({ ...summary, totals: { ...incomplete, historical_net_divines: 0 } })
    await expect(reader.authorSummary(author, 'Covens')).rejects.toThrow()
  })

  it('rejects rows from another registration on a scoped page', async () => {
    await expect(new SafeStrategyReader(async () => page()).list(listPath() + '&author=' + generation)).rejects.toThrow(/author/)
  })
})
