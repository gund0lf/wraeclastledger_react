export interface AuthorSummary {
  schema_version: 2
  author: { registration_id: string; display_name: string }
  shared_in: { id: string; name: string }[]
  league: string | null
  totals: { strategies: number; runs: number | null; maps: number | null; historical_net_divines: number | null;
    missing_evidence: boolean; ambiguous_run_identity: boolean
    subtotal?: { runs: number; maps: number | null; priced_runs: number; historical_net_divines: number | null } }
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const count = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0
const name = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 160

export function authorSummaryDisplay(totals: AuthorSummary['totals']) {
  const countLabel = (value: number, singular: string, plural: string) =>
    value.toLocaleString('en-US') + ' ' + (value === 1 ? singular : plural)
  const counts = [countLabel(totals.strategies, 'strategy', 'strategies')]
  const sub = totals.subtotal
  const runs = totals.runs ?? (sub?.runs || null)
  const maps = totals.maps ?? sub?.maps ?? null
  if (runs !== null) counts.push(countLabel(runs, totals.runs === null ? 'included run' : 'run', totals.runs === null ? 'included runs' : 'runs'))
  if (maps !== null) counts.push(countLabel(maps, totals.maps === null ? 'recorded map' : 'map', totals.maps === null ? 'recorded maps' : 'maps'))

  if (sub) {
    const coverage = sub.priced_runs ? 'Recorded subtotal · ' + countLabel(sub.priced_runs, 'contributing run', 'contributing runs') + '.' : 'No eligible runs with recorded profit.'
    const reasons: string[] = []
    if (totals.ambiguous_run_identity) reasons.push('Possible duplicate runs excluded.')
    if (totals.missing_evidence) reasons.push('Strategies with incomplete run records excluded.')
    if (sub.priced_runs < sub.runs) reasons.push('Runs without a recorded return excluded from wealth.')
    return { counts: counts.join(' · '), caption: [coverage, ...reasons].join(' '), wealth: sub.historical_net_divines }
  }

  let caption = 'Recorded net profit'
  if (totals.ambiguous_run_identity) caption = 'Totals hidden: some runs may be duplicates.'
  else if (totals.missing_evidence) caption = 'Totals hidden: some run details are missing.'
  else if (totals.historical_net_divines === null) caption = 'Wealth hidden: some runs have no recorded profit.'
  return { counts: counts.join(' · '), caption, wealth: totals.historical_net_divines }
}

export function isAuthorSummary(v: unknown, author: string, league: string): v is AuthorSummary {
  if (!record(v) || v.schema_version !== 2 || !record(v.author) || v.author.registration_id !== author ||
      !name(v.author.display_name) || v.league !== (league.trim().toLowerCase() || null) ||
      !Array.isArray(v.shared_in) || v.shared_in.length > 1 ||
      !v.shared_in.every(c => record(c) && c.id === 'home' && name(c.name)) || !record(v.totals)) return false
  const t = v.totals
  if (t.subtotal !== undefined) {
    const s = t.subtotal
    if (!record(s) || t.historical_net_divines !== null || !count(s.runs) || !count(s.priced_runs) ||
        Number(s.priced_runs) > Number(s.runs) || (s.maps !== null && !count(s.maps)) ||
        (s.priced_runs === 0 ? s.historical_net_divines !== null : typeof s.historical_net_divines !== 'number' || !Number.isFinite(s.historical_net_divines)) ||
        (t.runs !== null && s.runs !== t.runs) || (t.maps !== null && s.maps !== t.maps)) return false
  }
  if (typeof t.missing_evidence !== 'boolean' || typeof t.ambiguous_run_identity !== 'boolean') return false
  if ((t.missing_evidence || t.ambiguous_run_identity) &&
      (t.maps !== null || t.runs !== null || t.historical_net_divines !== null)) return false
  return count(t.strategies) && (t.maps === null || count(t.maps)) && (t.runs === null || count(t.runs)) &&
    (t.historical_net_divines === null || (typeof t.historical_net_divines === 'number' && Number.isFinite(t.historical_net_divines)))
}
