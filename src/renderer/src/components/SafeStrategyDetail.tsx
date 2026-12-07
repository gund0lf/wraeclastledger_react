import { encounterRollDetail } from '../../../shared/encounterRolls'
import { pooledSetup } from '../../../shared/pooledSetup'
import { StrategyEditor } from './StrategyEditor'
import { StrategyHistory } from './StrategyHistory'
import { useEditorCapabilities } from '../utils/useEditorCapabilities'
import { Alert, Badge, Button, Card, Group, Loader, Stack, Text, Tooltip } from '@mantine/core'
import { useEffect, useMemo, useState } from 'react'
import { safeIdentityKey, type SafeDetail, type SafeRun } from '../../../shared/safeStrategy'
import { safeStrategyReader } from '../utils/safeStrategyReader'
import { confirmedStrategyAuthor } from '../utils/safeStrategyTarget'
import { useSessionStore } from '../store/useSessionStore'
import { RegexLine } from './ui/RegexLine'
import { PoeItemIcon, type PoeItemCategory } from './ui/PoeItemIcon'
import { checkStrategyCompat } from '../utils/strategyCompat'
import { getManifest } from '../utils/gameData'
import { pooledAtlasDrops, runDeliriumLines, safeNumber, safeDate, recordedQuantityPrice, safePooledCostComponents, safeCostEvidenceMessage, safeSetupUnavailableMessage, safeContinuationMessage } from '../utils/safeStrategyPresentation'
import { PublicAuthorName } from './PublicAuthorName'
import { COLOR, FONT } from '../utils/uiTokens'
import { EconomicTile } from './StrategyCardPresentation'
import { LootEvidenceSummary } from './LootEvidenceSummary'
import { SectionLabel } from './ui/SectionLabel'
import { StatTile } from './ui/StatTile'
import { publicLootPresentation } from '../utils/strategyLootPresentation'
import { hasItemizedEmbers } from '../../../shared/covensShareCosts'
import { originatorPurchaseLabel } from '../../../shared/originatorPurchase'
import { bookedDeviceCosts, enchantName } from '../utils/covensCardCosts'
import { detailMoney, recordedCostBreakdown, recordedCount, publishedChiselName, safePooledPresentation } from '../utils/safeStrategyCardPresentation'
import { formatDivineValue } from '../utils/currencyDisplay'
import { formatRelativeAge } from '../utils/relativeTime'
import { TAG_COLORS, fullTagBadge } from '../utils/strategyConstants'
import { deliOrbItemName } from '../utils/itemIcons'
import { formatActiveTime } from '../utils/timeEstimate'
import './StrategyCard.css'

function Metrics({ values }: { values: Array<[string, number | null | undefined, string?]> }) {
  return <Group gap="xs" grow>{values.map(([label, value, unit]) => <Card key={label} className="strategy-card-run-metric" withBorder p="xs" style={{ minWidth: 105 }}>
    <Text size="xs" c="dimmed">{label}</Text><Text size="sm" fw={600} c={value != null && value < 0 ? 'red' : undefined}>{safeNumber(value, unit)}</Text>
  </Card>)}</Group>
}
function Costs({ value, maps, source }: { value: SafeRun['cost_breakdown']; maps: number | null; source: string }) {
  if (!value) return null
  const rows = [...(value.chisel ? [{ name: value.chisel.name, label: 'Chisel / map', price: value.chisel.price_each_chaos }] : []),
    ...value.scarabs.map(s => ({ name: s.name, label: 'Scarab', price: s.price_each_chaos })),
    ...(value.delirium ? [{ name: value.delirium.type, label: `${value.delirium.count_per_map} orb(s) / map · price each`, price: value.delirium.price_each_chaos }] : []),
    ...(value.astrolabe ? [{ name: value.astrolabe.type, label: `${value.astrolabe.count} used in ${safeNumber(maps)} maps · price each`, price: value.astrolabe.price_each_chaos }] : [])]
  if (!rows.length) return null
  return <Stack gap={3}><Text size="xs" c="dimmed">{source}</Text>{rows.map((r, i) => <Group key={i} justify="space-between">
    <Group gap={5}><PoeItemIcon name={r.name} size={18} /><Text size="xs">{r.name}</Text></Group>
    <Text size="xs">{r.label} · {r.price == null ? safeNumber(null, 'c') : r.price + 'c'}</Text>
  </Group>)}</Stack>
}
function Loot({ loot, quote }: { loot: SafeDetail['loot']; quote?: number | null }) {
  return loot ? <LootEvidenceSummary summary={publicLootPresentation(loot)} divinePrice={quote} />
    : null
}
function RunDelirium({ run }: { run: SafeRun }) {
  const lines = runDeliriumLines(run)
  return lines.length ? <Stack gap={2}><SectionLabel>Delirium</SectionLabel>
    {lines.map(line => <Text key={line} size="xs">{line}</Text>)}</Stack> : null
}
function OriginatorItem({ run, mode }: { run: SafeRun; mode: 'setup' | 'run' }) {
  const purchase = run.covens?.originator_purchase
  if (!purchase?.bought) return null
  return <SetupItem name="Originator's Exalted Orb" category="orb" value={originatorPurchaseLabel(purchase, mode)} />
}
function SetupItem({ name, coverage, value, color = 'orange', category = 'scarab' }: { name: string; coverage?: string; value: string; color?: string; category?: PoeItemCategory }) {
  return <Group gap={6} wrap="nowrap" className="strategy-card-setup-item">
    <PoeItemIcon name={name} size={20} category={category} /><Text size="xs" c={color} fw={600} style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{name}{coverage}</Text>
    <Text size="xs" c="dimmed" style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{value}</Text>
  </Group>
}
function DeviceItems({ run, part = 'all' }: { run: SafeRun | null; part?: 'threads' | 'enchant' | 'all' }) {
  if (!run?.covens) return null
  const data = run.covens
  const mapCount = run.observed.map_count
  const manifest = getManifest()
  const price = (p: NonNullable<typeof data.ember>['price_each']) => p ? p.amount + (p.unit === 'chaos' ? 'c' : 'd') + ' each' : 'Price unknown'
  return <>{part !== 'enchant' && run.thread_cost_corrected && !!data.threads?.length && <SectionLabel>Original Thread slot prices</SectionLabel>}
    {part !== 'enchant' && data.threads?.map(slot => <SetupItem key={slot.slot} category="thread"
    name={manifest.threads?.find(t => t.id === slot.id)?.name ?? slot.id}
    value={`×${slot.paid}${slot.granted ? ' + ' + slot.granted + ' granted' : ''} · ${price(slot.price_each)}${slot.paused ? ' · paused' : ''}`} />)}
    {part !== 'threads' && data.ember && !hasItemizedEmbers(data) && <SetupItem category="ember" name={manifest.embers?.find(e => e.id === data.ember?.id)?.name ?? data.ember.id}
      coverage={data.ember_used != null && mapCount != null && data.ember_used < mapCount ? ` · ${data.ember_used}/${mapCount} maps` : undefined}
      value={price(data.ember.price_each)} />}
    {part !== 'threads' && data.enchants?.map(row => <SetupItem key={row.id}
      name={enchantName(row.id)} category={row.id.startsWith('allflame-') ? 'ember' : 'orb'} coverage={mapCount !== null && row.used < mapCount ? ` · ${row.used}/${mapCount} maps` : undefined}
      value={price(row.price_each)} />)}
    {part !== 'threads' && !data.enchants && !!data.deified_maps && <SetupItem name="Divine Vessel" category="orb"
      coverage={mapCount !== null && data.deified_maps < mapCount ? ` · ${data.deified_maps}/${mapCount} maps` : undefined} value="" />}</>
}
function CostLine({ name, value, total = false }: { name: string; value: number | null | undefined; total?: boolean }) {
  return <Group gap={4} justify="space-between" wrap="nowrap" pt={total ? 5 : undefined} style={total ? { borderTop: `1px solid ${COLOR.border}` } : undefined}>
    <Text size="xs" c="dimmed">{name}</Text><Text size="xs" fw={total ? 700 : undefined} c={total ? 'yellow' : undefined}>{value == null ? '–' : value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'c'}</Text>
  </Group>
}
function RunCosts({ run }: { run: SafeRun }) {
  const maps = run.observed.map_count
  const total = run.economics.total_invest_chaos
  if (!run.covens || !maps) {
    return total != null && total > 0 && !run.cost_breakdown && !run.display_cost_breakdown
      ? <Text size="xs" c="dimmed">No recorded itemized costs.</Text> : null
  }
  const costs = bookedDeviceCosts([run], maps)
  const rows: Array<[string, number | null]> = []
  if (costs) {
    rows.push([costs.originator == null ? 'Base map + rolling costs' : 'Base map + other rolling costs', costs.base])
    if (costs.originator != null) rows.push(["Originator's Exalted Orbs", costs.originator])
    if (costs.threads || run.covens.threads?.some(t => !t.paused && (t.paid || t.granted))) rows.push(['Threads', costs.threads])
    if (run.covens.ember && !hasItemizedEmbers(run.covens)) rows.push([enchantName(run.covens.ember.id), costs.ember])
    for (const e of costs.enchants) rows.push([enchantName(e.id), e.perMap])
    if (run.setup.chisel && run.setup.chisel.toLowerCase() !== 'none') rows.push([publishedChiselName(run.setup.chisel) ?? 'Chisels', costs.chisel])
  }
  const remainder = total != null && rows.every(([,v]) => v != null) ? total - rows.reduce((n,[,v]) => n + (v ?? 0) * maps, 0) : null
  return <Stack gap={3}><SectionLabel>Run costs</SectionLabel>
    {rows.map(([name, value]) => <CostLine key={name} name={name} value={value === null ? null : Number((value * maps).toFixed(1))} />)}
    {remainder != null && remainder >= 0.05 && <CostLine name="Other costs · not itemized" value={remainder} />}
    <CostLine name="Investment" value={total} total /><CostLine name="All-in / map" value={total == null ? null : total / maps} />
  </Stack>
}
function Encounters({ runs, tile = false }: { runs: SafeRun[]; tile?: boolean }) {
  const samples = runs.flatMap(r => r.covens?.encounters ? [r.covens.encounters] : [])
  const readable = samples.reduce((n, s) => n + s.readable, 0)
  const rows = (['mirage', 'beyond', 'sentinel', 'wildwood', 'delirium'] as const).map(id => ({
    id, count: samples.reduce((n, sample) => n + sample.confirmed[id], 0)
  })).filter(row => row.count > 0)
  const unknownMaps = runs.reduce((n, r) => n + (r.covens?.encounters?.unknown ?? r.observed.map_count ?? 0), 0)
  const unknownRuns = runs.filter(r => !r.covens?.encounters && r.observed.map_count == null).length
  if (!rows.length) return null
  if (tile) {
    return <div className="strategy-encounter-tile" role="group" aria-label="Confirmed encounters">
      <div className="strategy-encounter-grid">
        {rows.sort((a, b) => b.count - a.count).map(({ id, count }) => {
          const name = id[0].toUpperCase() + id.slice(1)
          const share = count / readable * 100
          const recordedMaps = `${count.toLocaleString('en-US')} of ${recordedCount(readable, 'map')}`
          const percent = `${share.toFixed(1)}%`
          const rolls = encounterRollDetail(samples.map(sample => sample.rolls), id)
          const detail = `${name} confirmed on ${recordedMaps} (${percent}).`
          return <Tooltip key={id} events={{ hover: true, focus: true, touch: true }} withArrow
            w={218} p="xs" color={COLOR.bgRaised} style={{ border: `1px solid ${COLOR.borderSoft}`, whiteSpace: 'normal' }}
            label={<Stack gap={2}>
              <Group justify="space-between"><Text size="sm" c={COLOR.text} fw={700}>{name}</Text>
                <Text size="sm" c={COLOR.accent} fw={700}>{percent}</Text></Group>
              <Text size="xs" c={COLOR.textSoft}>Confirmed on {recordedMaps}</Text>
              {rolls && <>
                <table className="strategy-encounter-rolls"><thead><tr><th>Roll</th><th>Maps</th></tr></thead>
                  <tbody>{rolls.rows.map(row => <tr key={row.label}><td>{row.label}</td><td>{row.maps}</td></tr>)}</tbody>
                </table>
                {rolls.covered < count && <Text size="xs" c={COLOR.textSoft}>Recorded in {rolls.covered} of {count} maps.</Text>}
              </>}
            </Stack>}>
            <div className="strategy-encounter-stat" tabIndex={0} role="group" aria-label={detail}>
              <StatTile centered label={name} value={count} color={COLOR.accent} />
              <span className="strategy-encounter-track" aria-hidden="true">
                <span style={{ width: `${share}%`, backgroundColor: COLOR.accent }} />
              </span>
            </div>
          </Tooltip>
        })}
      </div>
      {unknownMaps > 0 && !unknownRuns && <Text size="xs" c="dimmed">Encounters recorded on {readable} of {readable + unknownMaps} maps.</Text>}
      {unknownRuns > 0 && <Text size="xs" c="dimmed">Encounter map count unavailable for {unknownRuns} {unknownRuns === 1 ? 'run' : 'runs'}.</Text>}
    </div>
  }
  return <Stack gap={2} mt="xs">{rows.length > 0 && <SectionLabel>Confirmed encounters</SectionLabel>}{rows.map(row =>
    <Text key={row.id} size="xs">{row.id[0].toUpperCase() + row.id.slice(1)} · {row.count}/{readable} maps</Text>)}
    {unknownMaps > 0 && !unknownRuns && <Text size="xs" c="dimmed">Encounters recorded on {readable} of {readable + unknownMaps} maps.</Text>}
    {unknownRuns > 0 && <Text size="xs" c="dimmed">Encounter map count unavailable for {unknownRuns} {unknownRuns === 1 ? 'run' : 'runs'}.</Text>}
  </Stack>
}
const panelStyle = { background: COLOR.surfaceSectionBg, border: `1px solid ${COLOR.border}`, borderRadius: 6, padding: 10 };

export function SafeStrategyDetail({ detail: d, onLoad, onContinue, onName, onSaved }: {
  detail: SafeDetail; onLoad: () => void; onContinue: () => void; onName: () => void; onSaved: () => void
}) {
  const features = useEditorCapabilities(d.scope === 'current')
  const [editing, setEditing] = useState(false)
  const canEdit = d.scope === 'current' && d.lifecycle.state === 'current' && (features.details || features.corrections || features.removal)
  const canName = d.first_naming_available || d.scope === 'current' && d.attribution?.status === 'active'
  const prefs = useSessionStore(s => s.authorPreferences)
  const [runs, setRuns] = useState<SafeRun[] | null>(null), [error, setError] = useState<string | null>(null), [retry, setRetry] = useState(0)
  const key = safeIdentityKey(d)
  const expectsEvidence = d.scope === 'current' && (d.coverage.run_count ?? 0) > 0
  useEffect(() => {
    let stop = false
    if (expectsEvidence) void safeStrategyReader.evidence(d).then(r => {
      if (!stop) { setRuns(r); setError(null) }
    }).catch(e => { if (!stop) setError(e.message) })
    return () => { stop = true }
  }, [d, key, expectsEvidence, retry])
  const pooledCosts = useMemo(() => runs && safePooledCostComponents(runs), [runs])
  const pooledView = useMemo(() => runs && (d.coverage.run_count ?? 0) > 1 ? safePooledPresentation(runs, d) : null, [runs, d])
  if (expectsEvidence && retry === 0 && (!features.loaded || (runs === null && error === null))) {
    return <Loader m="sm" size="sm" />
  }
  const authored = d.authored_history, reusable = d.reusable_setup.status === 'available' ? d.reusable_setup.value : null
  const own = confirmedStrategyAuthor(d, prefs), continuing = !!own && d.scope === 'current' && d.continuation_setup.status === 'available'
  const money = detailMoney(d), pooled = (d.coverage.run_count ?? 0) > 1
  const costs = authored?.setup_display?.cost_breakdown ?? null
  const breakdown = !pooled ? recordedCostBreakdown(costs,
    { ...d.setup, scarabs: d.setup.scarabs.map(s => s.name) },
    authored?.setup_display?.authored_map_count ?? null, d.economics.all_in_cost_per_map_chaos) : null
  const usesThreads = !!getManifest().leagueRules?.[d.league ?? '']?.threadSlots
  const deviceCosts = usesThreads ? bookedDeviceCosts(runs, d.coverage.map_count) : null
  const setupSummary = usesThreads ? pooledSetup(runs, d.coverage.run_count, d.coverage.map_count) : null
  const singleRun = !pooled && runs?.length === 1 ? runs[0] : null
  const extraTiles = usesThreads ? ([
    ['Maps', pooledAtlasDrops(runs, 'more_maps')], ['Threads', pooledAtlasDrops(runs, 'more_threads')],
    ['Div Cards', pooledAtlasDrops(runs, 'div_cards')],
  ] as const) : []
  const scarabs = costs?.scarabs ?? d.setup.scarabs
  const chisel = costs?.chisel?.name ?? d.setup.chisel
  const deli = costs?.delirium ?? d.setup.delirium
  const astro = costs?.astrolabe
  const observedDeli = d.ancillary.observed_delirium
  const multiplier = d.observed.multiplier_average ?? (!pooled ? authored?.observed.multiplier : null)
  const costDivines = pooledView?.costPerMapDivines ?? money.costSecondary
  const compatibility = checkStrategyCompat({ scarabs: d.setup.scarabs.map(s => ({ name: s.name, cost: s.price_each_chaos ?? 0 })),
    chisel: d.setup.chisel, atlas_tree_url: d.setup.atlas.url, game_data_patch_version: d.setup.game_data.patch_version })
  return <div data-safe-detail className="strategy-card-expanded strategy-card-triptych strategy-card-refined" style={{ padding: '16px 20px' }}>
    <StrategyHistory key={key} api={features.corrections ? safeStrategyReader : undefined} strategy={d}>{marker => <>
    <div className="strategy-card-header" style={{ marginBottom: 14, paddingBottom: 14, borderBottom: `1px solid ${COLOR.border}` }}>
      <div className="strategy-card-hero">
        <Stack className="strategy-card-hero-identity" gap={6}>
          <Text size="xl" fw={800} style={{ overflowWrap: 'anywhere' }}>{d.title || 'Untitled strategy'}</Text>
          <Group className="strategy-card-hero-tags" gap={4} wrap="wrap">{d.tags.map(t => <Badge key={t} size="sm" color={Object.hasOwn(TAG_COLORS, t) ? TAG_COLORS[t] : 'gray'} variant="light">{fullTagBadge(t)}</Badge>)}</Group>
          <Badge color="gray" size="xs" variant="outline">{d.scope === 'current' ? 'Live' : 'Frozen'} · Revision {d.revision}</Badge>
        </Stack>
        <Stack className="strategy-card-hero-meta" gap={2}>
          <Stack className="strategy-card-hero-attribution" gap={2}>
            <Text size="sm" c="dimmed">by <PublicAuthorName attribution={d.attribution} /></Text>
            <Text size="xs" c="dimmed">Published {safeDate(d.published_at)}</Text>
            <Text size="xs" c="dimmed">{d.league ?? 'League unrecorded'} · {recordedCount(d.coverage.run_count, 'run')}</Text>
          </Stack>
          <Stack className="strategy-card-hero-facts" gap={2}>
            <Text size="xs" c="dimmed" tt="uppercase">{recordedCount(d.observed.map_count, 'map')} · {safeNumber(d.observed.mod_average)} mod</Text>
            <Text size="xs" c="dimmed">{marker ? 'Updated' : 'Latest activity'} <Text span c="gray.3">{formatRelativeAge(d.updated_at ?? d.published_at)}</Text>{marker && <> · {recordedCount(d.coverage.map_count, 'map')} · {marker}</>} · Time {d.coverage.timed_map_count === 0 || d.coverage.timed_minutes === null ? '–' : formatActiveTime(d.coverage.timed_minutes * 60_000)}</Text>
            <Text size="xs" c="dimmed">Divine {pooled ? 'per-run snapshots' : safeNumber(money.quote, 'c')} · Div/hr {safeNumber(d.coverage.net_divines_per_hour)}</Text>
            <Text size="xs" c="dimmed">Game data r{d.setup.game_data.revision ?? '—'} · {d.setup.game_data.patch_version ?? 'unrecorded'} · Atlas {safeNumber(d.setup.atlas.points)}/{safeNumber(d.setup.atlas.points_max)}</Text>
            <Text size="xs" c="dimmed">Author mult. <Text span c="blue">{multiplier == null ? '–' : `${multiplier.toFixed(3)}×`}</Text></Text>
          </Stack>
        </Stack>
      </div>
    </div>
    <div className="strategy-card-economics" style={{ marginBottom: 14 }}>
      <EconomicTile label={pooled ? 'Historical net' : 'Net profit'} primaryValue={money.net} secondaryValue={money.netSecondary} color={d.economics.net_profit_chaos === null ? COLOR.textMuted : d.economics.net_profit_chaos < 0 ? COLOR.loss : COLOR.profit} />
      <EconomicTile label="Total investment" primaryValue={money.invest} secondaryValue={money.investSecondary} color={COLOR.textSoft} />
      <EconomicTile label="Profit / map" primaryValue={money.perMapChaos} secondaryValue={d.economics.net_per_map_divines === null ? null : money.perMap} color={(d.economics.net_profit_chaos ?? 0) < 0 ? COLOR.loss : COLOR.gold} />
      <EconomicTile label="Cost / map" primaryValue={money.cost} secondaryValue={costDivines === null ? null : formatDivineValue(costDivines)} color={COLOR.warning} />
    </div>
    </>}</StrategyHistory>
    {d.loot && <div className="strategy-card-loot-panel" style={{ ...panelStyle, padding: 8, marginBottom: 12 }}><Loot loot={d.loot} quote={money.quote} /></div>}
    {error && <Alert color="orange" p="xs">{error}<Button size="compact-xs" onClick={() => { setError(null); setRetry(v => v + 1) }}>Retry evidence</Button></Alert>}
    {runs && <details className="strategy-card-runs-panel" style={{ ...panelStyle, marginBottom: 8 }}>
      <summary style={{ fontSize: FONT.body, cursor: 'pointer' }}>Run evidence ({runs.length}) · {recordedCount(d.coverage.timed_run_count, 'timed run')} / {recordedCount(d.coverage.timed_map_count, 'timed map')}</summary>
      <Stack mt="xs">{runs.map(r => <Card key={r.ordinal} className="strategy-card-run" withBorder p="xs"><Stack gap="xs">
        <Text size="sm" fw={600}>Run {r.ordinal} · Contributed {r.contributed_on ?? 'date unrecorded'}</Text>
        <Metrics values={[[ 'Maps', r.observed.map_count ], ['Investment', r.economics.total_invest_chaos, 'c'], ['Net profit', r.economics.net_profit_chaos, 'c'], ['Divine at time', r.economics.divine_price_chaos, 'c'], ['Minutes', r.timing.reported_minutes]]} />
        <div className="strategy-run-columns">
          <Stack gap={3} style={panelStyle} className="strategy-run-investment">
            <SectionLabel>Map investment</SectionLabel>
            <DeviceItems run={r} />
            {r.covens?.orbs?.filter(o=>o.used>0).map(o=>{
              const name=getManifest().deliriumOrbs.find(item=>item.id===o.id)?.name ?? o.id
              return <SetupItem key={o.id} name={deliOrbItemName(name) ?? name} category="orb"
                value={o.used+' used · '+(o.price_each ? o.price_each.amount+(o.price_each.unit==='divine'?'d':'c')+' each' : 'Unit price unrecorded')} />
            })}<OriginatorItem run={r} mode="run" />
            <Costs value={r.cost_breakdown ?? r.display_cost_breakdown} maps={r.observed.map_count} source={r.cost_breakdown ? 'Exact recorded run prices' : 'Legacy display prices (not exact setup proof)'} />
          </Stack>
          <div style={panelStyle}><RunCosts run={r} /></div>
          <Stack gap={3} style={panelStyle}><RunDelirium run={r} />{usesThreads && r.covens && <Encounters runs={[r]} />}</Stack>
        </div>
        <Loot loot={r.loot} quote={r.economics.divine_price_chaos} />
      </Stack></Card>)}</Stack>
    </details>}
    {d.scope === 'frozen' && <Text size="xs" c="dimmed">Frozen aggregate snapshot. Individual run evidence is not available.</Text>}
    {compatibility.level !== 'ok' && <Alert color={compatibility.level === 'removed' ? 'red' : 'yellow'} p="xs" mb="xs" title="Historical setup compatibility">
      {compatibility.issues.map(issue => <Text key={`${issue.kind}:${issue.storedName}`} size="xs">{issue.detail}</Text>)}
    </Alert>}
    <div className="strategy-card-lower-grid strategy-detail-setup-grid">
      <div className="strategy-detail-investment" style={panelStyle}>
        <Stack gap={3} className="strategy-card-setup-scarabs">
          <SectionLabel>{usesThreads ? 'Map investment' : 'Scarabs'}{usesThreads && pooled ? ' · average prices' : pooledView ? ' · map-weighted costs' : singleRun?.thread_cost_corrected ? '' : ' · published setup prices'}</SectionLabel>
          {usesThreads && <DeviceItems run={singleRun} part="threads" />}
          <div className="strategy-card-scarab-list">{pooledView?.scarabItems.length ? pooledView.scarabItems.map((s, i) => <SetupItem key={i} name={s.name} value={safeNumber(s.perMap, 'c/map')} />)
            : scarabs.map((s, i) => <SetupItem key={i} name={s.name} value={safeNumber(s.price_each_chaos, 'c')} />)}</div>
          {!usesThreads && !scarabs.length && !pooledView?.scarabItems.length && <Text size="xs" c="dimmed">No recorded scarabs</Text>}
          {setupSummary?.items.filter(row => row.kind === 'thread').map(row => <SetupItem key={row.key} category="thread"
            name={getManifest().threads?.find(t => t.id === row.id)?.name ?? row.id} coverage={row.coverage}
            value={row.quantity + ' · ' + (row.price == null ? 'Price unknown' : Number(row.price.toFixed(2)) + 'c each')} />)}
          {usesThreads && pooled && !setupSummary && <Text size="xs" c="dimmed">Thread and Ember prices are listed by run.</Text>}
        </Stack>
        {(pooledView?.chiselItems.length || (chisel && chisel.toLowerCase() !== 'none')) ? <Stack gap={3} className="strategy-card-setup-chisel"><SectionLabel>Chisel</SectionLabel>
          {pooledView?.chiselItems.length ? pooledView.chiselItems.map(s => <SetupItem key={s.name} category="chisel" name={publishedChiselName(s.name)!} color="yellow" value={safeNumber(s.perMap, 'c/map')} />)
            : chisel && chisel.toLowerCase() !== 'none' ? <SetupItem category="chisel" name={publishedChiselName(chisel)!} color="yellow" value={safeNumber(costs?.chisel?.price_each_chaos, 'c/map')} /> : <Text size="xs" c="dimmed">{chisel ? 'None' : '–'}</Text>}
        </Stack> : null}
        {(!!pooledView?.deliriumItems.length || !!deli?.type) && <Stack gap={3} className="strategy-card-setup-deli"><SectionLabel>Delirium orbs</SectionLabel>
          {pooledView?.deliriumItems.length ? pooledView.deliriumItems.map(s => <SetupItem key={s.name} category="orb" name={deliOrbItemName(s.name) ?? s.name} color="grape" value={safeNumber(s.perMap, 'c/map')} />)
            : deli?.type ? <SetupItem category="orb" name={deliOrbItemName(deli.type) ?? deli.type} color="grape" value={recordedQuantityPrice(deli.count_per_map, costs?.delirium?.price_each_chaos, true)} /> : null}
        </Stack>}
        {(!!pooledView?.astrolabeItems.length || !!astro?.type || !!d.setup.astrolabe) && <Stack gap={3} className="strategy-card-setup-astro"><SectionLabel>Astrolabe</SectionLabel>
          {pooledView?.astrolabeItems.length ? pooledView.astrolabeItems.map(s => <SetupItem key={s.name} category="astrolabe" name={s.name} color="teal" value={safeNumber(s.perMap, 'c/map')} />)
            : astro?.type || d.setup.astrolabe ? <SetupItem category="astrolabe" name={astro?.type ?? d.setup.astrolabe!} color="teal" value={recordedQuantityPrice(astro?.count, astro?.price_each_chaos)} /> : null}
        </Stack>}
        {!usesThreads && authored?.setup_display?.source === 'legacy_display' && <Text size="xs" c="dimmed">Legacy display prices; not exact setup proof.</Text>}
        {usesThreads && (singleRun?.covens?.ember || singleRun?.covens?.enchants?.length || singleRun?.covens?.deified_maps ||
            runs?.some(r => r.covens?.ember || r.covens?.enchants?.length || r.covens?.deified_maps)) ? <Stack gap={3}>
          <SectionLabel>Enchant</SectionLabel>
          {singleRun ? <DeviceItems run={singleRun} part="enchant" /> : setupSummary ? setupSummary.items.filter(row => row.kind === 'enchant').map(row =>
            <SetupItem key={row.key} name={enchantName(row.id)} coverage={row.coverage} category={row.id.startsWith('allflame-') ? 'ember' : 'orb'}
              value={row.price == null ? 'Price unknown' : Number(row.price.toFixed(2)) + 'c each'} />) : <Text size="xs" c="dimmed">See run evidence</Text>}
        </Stack> : null}
        {setupSummary?.purchase && <Stack gap={3}><SectionLabel>Map crafting</SectionLabel><SetupItem name="Originator's Exalted Orb" category="orb" value={originatorPurchaseLabel(setupSummary.purchase, 'setup') + setupSummary.purchaseCoverage} /></Stack>}
        {!!singleRun?.covens?.originator_purchase?.bought && <Stack gap={3}><SectionLabel>Map crafting</SectionLabel>
          <OriginatorItem run={singleRun} mode="setup" />
        </Stack>}
      </div>
      <div className="strategy-card-cost-panel" style={panelStyle}>
        <SectionLabel mb={3}>{pooled ? 'Historical cost breakdown / map' : 'Cost breakdown / map'}</SectionLabel>
        <Stack gap={6} className="strategy-card-cost-list">
          {usesThreads ? <>
            <CostLine name={deviceCosts?.originator != null ? 'Base map + other rolling costs' : 'Base map + rolling costs'} value={deviceCosts?.base} />
            {deviceCosts?.originator != null && <CostLine name="Originator's Exalted Orbs" value={deviceCosts.originator} />}
            {runs?.some(r => r.covens?.threads?.some(t => t.paid > 0 && !t.paused)) && <CostLine name="Threads" value={deviceCosts?.threads} />}
            {runs?.some(r => r.covens?.ember && !hasItemizedEmbers(r.covens)) && <CostLine name="Allflame Ember" value={deviceCosts?.ember} />}
            {deviceCosts?.enchants.map(row => <CostLine key={row.id} name={enchantName(row.id)} value={row.perMap} />)}
            {runs?.some(r => r.setup.chisel && r.setup.chisel.toLowerCase() !== 'none') && <CostLine name="Chisels" value={deviceCosts?.chisel} />}
          </> : <>
          <CostLine name="Base map + rolling costs" value={pooled ? pooledView?.baseAndRolling : authored?.setup_display?.combined_map_rolling_cost_per_map_chaos ?? breakdown?.baseAndRolling} />
          <CostLine name={publishedChiselName(chisel) ?? 'Chisels'} value={pooled ? pooledCosts?.Chisel : breakdown?.chisel} />
          <CostLine name="Scarabs" value={pooled ? pooledCosts?.Scarabs : breakdown?.scarabs} />
          <CostLine name="Delirium orbs" value={pooled ? pooledCosts?.['Delirium orbs'] : breakdown?.deliriumOrbs} />
          <CostLine name="Astrolabe" value={pooled ? pooledCosts?.Astrolabe : breakdown?.astrolabe} />
          </>}
          <CostLine name={pooled ? 'Map-weighted all-in' : '= All-in'} value={d.economics.all_in_cost_per_map_chaos} total />
          {pooled && !usesThreads && <Text size="xs" c="dimmed">{pooledView ? 'Map-weighted authored costs. Base map and rolling costs remain combined.' : pooledCosts ? 'Map-weighted components only. The complete base / rolling remainder is unrecorded.' : safeCostEvidenceMessage(runs, error, d.scope)} Exact run prices are under Run evidence.</Text>}
        </Stack>
      </div>
      <div className="strategy-card-map-panel" style={panelStyle}>
        <Group justify="space-between" align="baseline" gap="xs" mb={6}>
          <SectionLabel>Map averages</SectionLabel>
          <Text size="xs" c="dimmed" ml="auto" ta="right">{d.setup.map_type ?? 'Map setup unrecorded'} · Party {d.setup.party_size ?? 'unrecorded'}</Text>
        </Group>
        {observedDeli && <Badge size="xs" color="grape" variant="outline" mb={6}>Observed Delirium · {observedDeli.sample_size} maps</Badge>}
        <div className={usesThreads ? 'strategy-card-map-stats strategy-detail-map-averages' : 'strategy-card-map-stats'}>
          {([
            [usesThreads ? 'Atlas Drops' : 'Quantity', usesThreads ? pooledAtlasDrops(runs) : d.observed.quantity_average],
            ['Rarity', d.observed.rarity_average], ['Pack size', d.observed.pack_size_average],
            ['Currency', d.observed.currency_average], ...extraTiles,
          ] as const).map(([label, value]: readonly [string, number | null]) => value != null && value !== 0
            ? <StatTile key={label} boxed centered label={label} value={safeNumber(value, '%')} color={COLOR.accent} /> : null)}
          {usesThreads && runs && <Encounters runs={runs} tile />}
        </div>
        {(!usesThreads || observedDeli) && <Stack gap={4} mt="xs">
          {!usesThreads && <Text size="xs" c="dimmed">Multiplying Modifiers: {d.setup.multiplying_modifiers?.allocated == null ? '–' : d.setup.multiplying_modifiers.allocated ? `allocated · ${safeNumber(d.setup.multiplying_modifiers.fragment_count)} fragments` : 'not allocated'}</Text>}
          {observedDeli && <Text size="xs" c="dimmed">{observedDeli.levels.map(l => `${l.percentage}% on ${l.count} maps`).join(', ')}{observedDeli.rewards.length > 0 && ` · ${observedDeli.rewards.map(r => `${r.name}: ${r.count}`).join(', ')}`}</Text>}
        </Stack>}
      </div>
      {d.notes && <div className="strategy-card-supporting-note" style={panelStyle}><SectionLabel>Notes</SectionLabel><Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{d.notes}</Text></div>}
      <Stack gap={5} className="strategy-card-supporting-evidence">
        {d.ancillary.excluded_drops && <Text size="xs">Excluded drops ({safeNumber(d.ancillary.excluded_drops.declared_count)}): {d.ancillary.excluded_drops.entries.map(e => `${e.name} (${safeNumber(e.chaos, 'c')})`).join(', ')} · Total {safeNumber(d.ancillary.excluded_drops.total_chaos, 'c')} · {d.ancillary.excluded_drops.complete ? 'complete' : 'partial list'}</Text>}
        {d.ancillary.gem_leveling && <Text size="xs">Gem leveling outside map profit: {safeNumber(d.ancillary.gem_leveling.count)} gems · Buy {safeNumber(d.ancillary.gem_leveling.buy_chaos, 'c')} · Sell {safeNumber(d.ancillary.gem_leveling.sell_chaos, 'c')} · Net {safeNumber(d.ancillary.gem_leveling.net_chaos, 'c')}</Text>}
      </Stack>
    </div>
    {(d.setup.run_regex || d.setup.slam_regex || d.rare_regexes?.potential || d.rare_regexes?.keeper) && <Stack gap={6} className="strategy-card-regex-wide" style={panelStyle}>
      {d.setup.run_regex && <RegexLine value={d.setup.run_regex} badge="Run" badgeColor="green" />}
      {d.rare_regexes?.potential && <RegexLine value={d.rare_regexes.potential} badge="Potential" />}
      {d.rare_regexes?.keeper && <RegexLine value={d.rare_regexes.keeper} badge="Keeper" />}
      {d.setup.slam_regex && <RegexLine value={d.setup.slam_regex} badge="Slam" badgeColor="orange" />}
    </Stack>}
    <Group className="strategy-card-actions">
      <Button size="xs" variant="light" disabled={!reusable} onClick={onLoad}>Load Build Settings</Button>
      {d.setup.atlas.url && <Button size="xs" variant="default" onClick={() => window.open(d.setup.atlas.url!, '_blank', 'noopener,noreferrer')}>Atlas Tree · {safeNumber(d.setup.atlas.points)} / {safeNumber(d.setup.atlas.points_max)}</Button>}
      <Button size="xs" variant="light" disabled={!continuing} onClick={onContinue}>Continue strategy</Button>
      {canEdit && <Button size="xs" variant="default" onClick={() => setEditing(true)}>Edit strategy</Button>}
      {!canEdit && canName && (d.scope === 'frozen' || features.loaded) && <Button size="xs" variant="default" onClick={onName}>{d.attribution === null ? 'Name this strategy' : 'Manage attribution'}</Button>}
    </Group>
    {canEdit && editing && <StrategyEditor detail={d} runs={runs} features={features} canName={canName} onName={onName}
      close={() => setEditing(false)} saved={() => { setEditing(false); onSaved() }} />}
    <Stack gap={3} mt="xs" align="center">
      {!continuing && <Text size="xs" c="dimmed">{d.scope === 'frozen' ? 'Frozen strategies cannot be continued.' : d.continuation_setup.status === 'unavailable'
        ? safeContinuationMessage(d.continuation_setup.reason, d.first_naming_available) : 'Confirm the assigned public name to continue. Discord verifies ownership.'}</Text>}
      {!reusable && <Text size="xs" c="dimmed">{d.reusable_setup.status === 'unavailable' && safeSetupUnavailableMessage(d.reusable_setup.reason)}</Text>}
    </Stack>
  </div>
}
