import { isAuthorSummary } from '../../../shared/publicAuthorSummary'
import { validateHistory } from './strategyChangeHistory'
import { getManifest } from './gameData'
import { parseSafeCatalogue, parseSafeDetail, parseSafeEvidence, parseSafeList, sameSafeIdentity, safeIdentityKey, safeSortOrder,
  type SafeDetail, type SafeIdentity, type SafeList, type SafeRun, type SafeSnapshot } from '../../../shared/safeStrategy'

export type SafeRead = (path: string) => Promise<unknown>
const bridge: SafeRead = async path => {
  const r = await window.api.authorHandoff({ action: 'read', path })
  if (!r.ok) throw Object.assign(new Error(r.error), { status: r.status })
  return r.value
}
export const safeDetailPath = (i: Pick<SafeIdentity, 'scope' | 'snapshot_key' | 'id'>) => i.scope === 'frozen'
  ? `/web/v2/retrospectives/${i.snapshot_key}/strategies/${i.id}` : `/web/v2/strategies/${i.id}`

/** One cache for each exact public evidence generation, shared by costs and disclosure. */
export class SafeStrategyReader {
  private evidenceCache = new Map<string, Promise<SafeRun[]>>()
  constructor(private read: SafeRead = bridge) {}
  async changeHistory(id: string, revision: number, signal: AbortSignal, before?: number) {
    signal.throwIfAborted()
    const path = '/web/v2/strategies/' + id + '/evidence?format=change-history-v2'
    const page = await this.read(path + (before === undefined ? '' : '&before=' + before))
    signal.throwIfAborted()
    validateHistory(page, revision, before)
    return page
  }
  async authorSummary(id: string, league: string) {
    const params = new URLSearchParams({ author: id, summary: 'author' })
    if (league) params.set('league', league)
    const result = await this.read('/web/v2/strategies?' + params)
    if (!isAuthorSummary(result, id, league)) throw new Error('The author summary does not match the requested profile.')
    return result
  }
  async list(path: string): Promise<SafeList> {
    const page = parseSafeList(await this.read(path))
    const url = new URL(path, 'http://127.0.0.1'), snapshot = url.pathname.match(/retrospectives\/([^/]+)\//)?.[1] ?? null
    const author = url.searchParams.get('author')
    if (author && page.strategies.some(row => row.attribution?.registration_id !== author || row.attribution.status !== 'active'))
      throw new Error('The strategy list does not match the requested author.')
    if (page.scope !== (snapshot ? 'frozen' : 'current') || page.snapshot_key !== snapshot ||
      page.limit !== Number(url.searchParams.get('limit') ?? 20) ||
      page.sort !== (url.searchParams.get('sort') ?? (snapshot ? 'score' : 'activity')) || page.order !== (url.searchParams.get('order') ?? safeSortOrder(page.sort)) ||
      page.strategies.length > page.limit || new Set(page.strategies.map(r => r.id)).size !== page.strategies.length ||
      page.strategies.some(r => r.scope !== page.scope || r.snapshot_key !== page.snapshot_key)) throw new Error('The strategy page identity changed. Refresh to continue.')
    return page
  }
  async detail(identity: SafeIdentity, fresh = false): Promise<SafeDetail> {
    const path = safeDetailPath(identity)
    const payload = await this.read(path + '?format=mixed-chisels-v1&naming=1').catch(error => {
      if (error?.status !== 400) throw error
      return this.read(path + '?format=rare-regex-v1&naming=1')
    }).catch(error => {
      if (error?.status !== 400) throw error
      return this.read(path + '?format=farm-profit-v2&naming=1')
    }).catch(error => {
      if (error?.status !== 400) throw error
      return this.read(path + '?format=farm-profit-v2')
    }).catch(error => {
      if (error?.status !== 400) throw error
      return this.read(path + '?format=covens-enchants-v2')
    }).catch(error => {
      if (error?.status !== 400) throw error
      return this.read(path + '?format=covens-enchants-v1')
    }).catch(error => {
      if (error?.status !== 400) throw error
      return this.read(path + '?format=covens-v1')
    })
    const d = parseSafeDetail(payload)
    if (d.id !== identity.id || d.scope !== identity.scope || d.snapshot_key !== identity.snapshot_key ||
      (!fresh && !sameSafeIdentity(d, identity))) throw new Error('The strategy changed. Refresh its card to continue.')
    if (d.lifecycle.state !== d.scope || (d.scope === 'frozen' && (d.continuation_setup.status !== 'unavailable' || d.continuation_setup.reason !== 'frozen')))
      throw new Error('Unsupported strategy lifecycle.')
    return d
  }
  async catalogue(): Promise<SafeSnapshot[]> { return parseSafeCatalogue(await this.read('/web/v2/retrospectives')).snapshots }
  evidence(d: SafeDetail): Promise<SafeRun[]> {
    if (d.scope !== 'current') return Promise.reject(new Error('Frozen history is contained in its snapshot.'))
    const key = safeIdentityKey(d), cached = this.evidenceCache.get(key)
    if (cached) return cached
    if (this.evidenceCache.size >= 20) this.evidenceCache.delete(this.evidenceCache.keys().next().value!)
    const pending = this.readEvidence(d).catch(e => { if (this.evidenceCache.get(key) === pending) this.evidenceCache.delete(key); throw e })
    this.evidenceCache.set(key, pending)
    return pending
  }
  private async readEvidence(d: SafeDetail): Promise<SafeRun[]> {
    const runs: SafeRun[] = [], cursors = new Set<string>()
    const formats = getManifest().leagueRules?.[d.league ?? '']?.threadSlots
      ? ['booked-item-costs-v1', 'thread-corrections-v1', 'farm-profit-v2', 'covens-enchants-v2', 'covens-enchants-v1', 'covens-costs-v1']
      : ['farm-profit-v2', '']
    let includePurchase = formats[0] === 'booked-item-costs-v1'
    let includeChisel = includePurchase ? 2 : 0
    let includeRolls = includePurchase
    let formatIndex = 0
    let cursor: string | null = null
    do {
      const params = new URLSearchParams({ revision: String(d.revision), read_version: d.read_version, limit: '20' })
      if (cursor) params.set('cursor', cursor)
      let body: unknown
      for (;;) {
        const format = formats[formatIndex]
        if (includeChisel) params.set('chisel',includeChisel===2?'3':'1')
        else params.delete('chisel')
        if (includeRolls) params.set('rolls', '1')
        else params.delete('rolls')
        if (includePurchase) params.set('originator', '1')
        else params.delete('originator')
        if (format) params.set('format', format)
        else params.delete('format')
        try {
          body = await this.read(`${safeDetailPath(d)}/evidence?${params}`)
          break
        } catch (error) {
          if (cursor || (error as { status?: number } | null)?.status !== 400 || formatIndex + 1 >= formats.length) throw error
          if (includeChisel) includeChisel--
          else if (includeRolls) includeRolls = false
          else if (includePurchase) includePurchase = false
          else formatIndex++
        }
      }
      const page = parseSafeEvidence(body)
      if (page.strategy_id !== d.id || page.revision !== d.revision || page.read_version !== d.read_version ||
        page.runs.some((r, i) => r.ordinal !== runs.length + i + 1) || runs.length + page.runs.length > 100)
        throw new Error('Historical evidence changed or is incomplete. Refresh the strategy.')
      runs.push(...page.runs); cursor = page.next_cursor
      if (cursor && (!page.runs.length || cursors.has(cursor))) throw new Error('Invalid evidence cursor.')
      if (cursor) cursors.add(cursor)
    } while (cursor)
    if (d.coverage.run_count !== null && runs.length !== d.coverage.run_count) throw new Error('Historical evidence is incomplete.')
    return runs
  }
}
export const safeStrategyReader = new SafeStrategyReader()

export class SafeBrowserRequests {
  private listeners = new Set<() => void>()
  private generation = 0
  private attempt = 0
  private detailAttempt = 0
  private filterTimer: ReturnType<typeof setTimeout> | undefined
  private timer: ReturnType<typeof setInterval> | undefined
  private state: { path: string | null; page: SafeList | null; detail: SafeDetail | null; expanded: string | null; loading: boolean; error: string | null } =
    { path: null, page: null, detail: null, expanded: null, loading: false, error: null }
  constructor(private reader = safeStrategyReader) {}
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  getSnapshot = () => this.state
  reportActionError(detail: SafeDetail, error: unknown) {
    if (this.state.detail === detail) this.update({ error: error instanceof Error ? error.message : 'Could not complete the strategy action.' })
  }
  private update(p: Partial<typeof this.state>) { this.state = { ...this.state, ...p }; this.listeners.forEach(f => f()) }
  activate(path: string) {
    const changedFilters = this.state.path?.startsWith('/web/v2/strategies?') && path.startsWith('/web/v2/strategies?')
    this.deactivate()
    this.update({ path, loading: true })
    if (changedFilters) this.filterTimer = setTimeout(this.refresh, 180)
    else void this.refresh()
    this.timer = setInterval(() => {
      if (!this.state.expanded && !this.state.loading && (this.state.page?.strategies.length ?? 0) <= 20)
        void this.load(false, true)
    }, 300000)
  }
  deactivate() { this.generation++; this.attempt++; this.detailAttempt++; clearInterval(this.timer); clearTimeout(this.filterTimer)
    this.update({ path: null, page: null, detail: null, expanded: null, loading: false, error: null }) }
  refresh = () => { clearTimeout(this.filterTimer); return this.load(false) }
  more = () => this.state.page?.next_cursor && !this.state.loading ? this.load(true) : Promise.resolve()
  private async load(more: boolean, background = false) {
    if (!this.state.path) return
    const g = this.generation, a = ++this.attempt, owns = () => g === this.generation && a === this.attempt
    this.detailAttempt++; this.update({ loading: true, error: null, detail: null })
    try {
      const previous = this.state.page
      const path = this.state.path + (more ? '&cursor=' + encodeURIComponent(previous!.next_cursor!) : '')
      const page = await this.reader.list(path)
      // The user can open a card while a background list request is in flight.
      if (!owns() || (background && this.state.expanded)) return
      if (more && previous && (page.read_version !== previous.read_version || page.scope !== previous.scope || page.snapshot_key !== previous.snapshot_key))
        throw new Error('The results changed. Refresh to continue.')
      const rows = more && previous ? [...previous.strategies, ...page.strategies.filter(r => !previous.strategies.some(p => p.id === r.id))] : page.strategies
      const expanded = rows.some(r => r.id === this.state.expanded) ? this.state.expanded : null
      // A card may have been opened while this list was loading. Its response and
      // error belong to the old list, even if the new list no longer has that row.
      this.detailAttempt++
      this.update({ page: { ...page, strategies: rows }, expanded, detail: null, error: null })
      if (expanded) void this.expand(expanded)
    } catch (e) { if (owns() && !(background && this.state.expanded)) this.update({ error: e instanceof Error ? e.message : 'Could not load strategies.' }) }
    finally { if (owns()) this.update({ loading: false }) }
  }
  expand = async (id: string | null) => {
    const g = this.generation, a = ++this.detailAttempt, owns = () => g === this.generation && a === this.detailAttempt
    this.update({ expanded: id, detail: null, error: null })
    const row = this.state.page?.strategies.find(r => r.id === id)
    if (!row) return
    try { const detail = await this.reader.detail(row); if (owns()) this.update({ detail }) }
    catch (e) { if (owns()) this.update({ error: e instanceof Error ? e.message : 'Could not load details.' }) }
  }
}
