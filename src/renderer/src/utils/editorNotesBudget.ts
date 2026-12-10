import type { SafeDetail, SafeRun } from '../../../shared/safeStrategy'
import type { DiscordImport } from './parseDiscordExport'
import { formatDiscordExport, postedCardExport } from './discordExport'
import { computeCompactShareBudget, NOTES_LINE_OVERHEAD } from './exportBudget'

// Reconstruct the visible body only for estimating space. The bot fits the exact
// authored body and revision header when it redraws the message.
export function editorNotesMax(d: SafeDetail, run: SafeRun | undefined, title: string, tags: string[]) {
  if (!run || !run.observed.map_count) return null
  const costs = run.cost_breakdown ?? run.display_cost_breakdown
  const setup = d.setup, e = run.economics, o = run.observed
  const gem = d.ancillary.gem_leveling
  const card: DiscordImport & { chiselRows?: SafeRun["chisel_rows"] } = {
    chiselRows: run.chisel_rows,
    strategyName: title.trim(), typeTags: tags, strategyNotes: '', operation: null, operationError: null,
    updateStrategyId: null, evidenceTargetStrategyId: null, evidenceExpectedRevision: null, evidenceRunKey: null,
    evidenceRunStartedAt: null, evidenceRunEndedAt: null, setupFingerprint: null, lootSummary: null, lootSummaryInvalid: false,
    mapCount: o.map_count!, mapType: setup.map_type ?? '', multiplier: o.multiplier ?? 1, avgQuant: o.quantity_average ?? 0,
    avgRarity: o.rarity_average ?? 0, avgPack: o.pack_size_average ?? 0, avgCurr: o.currency_average ?? 0,
    perMapCost: (e.total_invest_chaos ?? 0) / run.observed.map_count, totalInvest: e.total_invest_chaos ?? 0,
    totalReturn: (e.total_invest_chaos ?? 0) + (e.net_profit_chaos ?? 0), netProfit: e.net_profit_chaos ?? 0,
    divPerMap: e.net_per_map_divines ?? 0, divPrice: e.divine_price_chaos ?? 0, chisel: setup.chisel ?? 'None',
    chiselPrice: costs?.chisel?.price_each_chaos ?? 0, runRegex: setup.run_regex ?? '', slamRegex: setup.slam_regex ?? '',
    scarabs: setup.scarabs.map(s => s.name), scarabCosts: setup.scarabs.map(s => s.price_each_chaos ?? 0),
    atlasTreeUrl: setup.atlas.url ?? '', deliOrbQty: costs?.delirium?.count_per_map ?? 0,
    deliOrbType: costs?.delirium?.type ?? '', deliOrbPrice: costs?.delirium?.price_each_chaos ?? 0,
    astroType: costs?.astrolabe?.type ?? '', astroCount: costs?.astrolabe?.count ?? 0, astroPrice: costs?.astrolabe?.price_each_chaos ?? 0,
    excludedDrops: d.ancillary.excluded_drops?.entries.map(item => ({ name: item.name, value: item.chaos ?? 0 })) ?? [],
    gemInfo: gem?.count ? { count: gem.count, buy: gem.buy_chaos ?? 0, sell: gem.sell_chaos ?? 0, net: gem.net_chaos ?? 0 } : null,
    sessionMinutes: run.timing.reported_minutes, groupSize: setup.party_size, isGroupPlay: !!setup.group_play,
    atlasPoints: setup.atlas.points, atlasPointsMax: setup.atlas.points_max, league: d.league ?? '',
    observedModAverage: o.mod_average, observedModSampleSize: o.mod_sample_size, observedDelirium: null,
    multiplyingModifiersAllocated: setup.multiplying_modifiers?.allocated ?? null,
    multiplyingModifiersFragmentCount: setup.multiplying_modifiers?.fragment_count ?? null,
    gameDataRevision: setup.game_data.revision, gameDataPatchVersion: setup.game_data.patch_version,
    covens: run.covens ?? undefined,
  }
  const body = postedCardExport(formatDiscordExport(card), card)
  const caption = d.loot?.rows.length ? '**Loot breakdown:** ' + d.loot.rows.length + ' item rows\n\n' : ''
  return computeCompactShareBudget('', caption + body, caption + body, 0, null, !!run.chisel_rows?.length).notesMax
}

export function notesAllowanceText(max: number, used: number, editedCard = false) {
  const notice = 'Full notes on the website and in the app.'
  const lineSpace = max + NOTES_LINE_OVERHEAD - 1
  const suffixLength = lineSpace >= notice.length ? 2 + notice.length : 1
  const excerptMax = editedCard ? Math.max(0, max - suffixLength) : max
  const count = (n: number) => n.toLocaleString('en-US')
  return used <= max ? 'Discord card: about ' + count(max - used) + ' characters left for notes.'
    : 'About ' + count(excerptMax) + ' of your ' + count(used) + ' characters will appear on Discord. The app and website will show all ' + count(used) + '.'
}
