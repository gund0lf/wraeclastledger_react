/**
 * WP9 Tier 1 — local time estimates from map parse timestamps.
 *
 * Stance (IMPROVEMENT_PLAN 0.2, locked): time metrics are strictly optional,
 * derived, and never load-bearing. div/MAP stays the primary comparison unit.
 * This module computes a LOCAL estimate only — it is never shared, never
 * persisted, and never feeds any other metric.
 *
 * Method: sort the parsedAt timestamps, take inter-map gaps, drop outlier
 * gaps (> OUTLIER_GAP_FACTOR x the median gap = breaks/AFK/town time), sum
 * the rest as "active time". maps/hour = counted gaps per active hour (each
 * counted gap represents one completed map). Requires MIN_TIMESTAMPED_MAPS
 * timestamped maps before it produces anything at all.
 *
 * Old persisted maps lack parsedAt (Tier 0 was additive) — they are simply
 * ignored, so mixed sessions degrade gracefully.
 */
import { MapData } from '../types';

export const MIN_TIMESTAMPED_MAPS = 5;
export const OUTLIER_GAP_FACTOR = 3;
/** Below this much measured active time, any rate extrapolation is noise
 *  (a paste-burst of 5 maps in 20s would otherwise show ~12000 maps/h —
 *  observed live 2026-07-06). No estimate is better than an absurd one. */
export const MIN_ACTIVE_MS = 10 * 60_000;

export interface TimeEstimate {
  /** Sum of counted (non-outlier) gaps, in ms. */
  activeMs: number;
  /** Counted maps per active hour. */
  mapsPerHour: number;
  /** How many maps carried a usable parsedAt. */
  timestampedMaps: number;
  /** Gaps included in the estimate. */
  countedGaps: number;
  /** Break-like gaps excluded (> factor x median). */
  excludedGaps: number;
}

export interface AutomaticPaceStatus {
  badge: string;
  color: 'blue' | 'gray' | 'yellow';
  detail: string;
}

/** One shared readiness presentation for every surface that explains the
 * capture-derived clock. This keeps Map Log and Run Statistics from describing
 * the same timestamps as if they were different timers. */
export function automaticPaceStatus(
  estimate: TimeEstimate | null,
  timestampedMaps: number,
): AutomaticPaceStatus {
  if (estimate) {
    return {
      badge: 'Estimating',
      color: 'blue',
      detail: `${estimate.mapsPerHour.toFixed(1)} maps/h · ${formatActiveTime(estimate.activeMs)} active${
        estimate.excludedGaps > 0
          ? ` · ${estimate.excludedGaps} break${estimate.excludedGaps === 1 ? '' : 's'} excluded`
          : ''
      }`,
    };
  }
  if (timestampedMaps === 0) {
    return {
      badge: 'Ready',
      color: 'gray',
      detail: 'Copy a map before entering; the next capture completes its timer.',
    };
  }
  if (timestampedMaps < MIN_TIMESTAMPED_MAPS) {
    return {
      badge: `${timestampedMaps}/${MIN_TIMESTAMPED_MAPS} captures`,
      color: 'yellow',
      detail: 'Timing started — keep capturing once before each map.',
    };
  }
  return {
    badge: 'Sampling',
    color: 'yellow',
    detail: `Keep capturing until at least ${MIN_ACTIVE_MS / 60_000} minutes of usable activity are measured.`,
  };
}

/**
 * Returns null when there is not enough data for a meaningful estimate:
 * fewer than MIN_TIMESTAMPED_MAPS timestamped maps, or less than
 * MIN_ACTIVE_MS of measurable active time (bulk pastes, identical stamps).
 */
export function computeTimeEstimate(
  maps: ReadonlyArray<Pick<MapData, 'parsedAt'>>
): TimeEstimate | null {
  return getAutomaticPace(maps).estimate;
}

export function getAutomaticPace<T extends Pick<MapData, 'parsedAt'>>(maps: readonly T[]) {
  const timed = maps
    .filter((map): map is T & { parsedAt: number } => typeof map.parsedAt === 'number' && Number.isFinite(map.parsedAt))
    .sort((a, b) => a.parsedAt - b.parsedAt);
  const gaps = timed.slice(1).map((next, index) => next.parsedAt - timed[index].parsedAt);
  const sorted = [...gaps].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n === 0 ? 0 : n % 2 === 1
    ? sorted[(n - 1) / 2]
    : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;

  // Degenerate median (paste bursts) would exclude every real gap — keep all
  // instead; the MIN_ACTIVE_MS guard below still rejects burst-only sessions.
  const intervals = timed.map((map, index) => {
    const durationMs = gaps[index] ?? null;
    const excluded = durationMs !== null && median > 0 && durationMs > median * OUTLIER_GAP_FACTOR;
    return { map, durationMs, excluded };
  });
  let activeMs = 0;
  let countedGaps = 0;
  for (const interval of intervals) {
    if (interval.durationMs === null || interval.excluded) continue;
    activeMs += interval.durationMs;
    countedGaps++;
  }
  const estimate: TimeEstimate | null = timed.length >= MIN_TIMESTAMPED_MAPS && activeMs >= MIN_ACTIVE_MS
    ? { activeMs, mapsPerHour: countedGaps / (activeMs / 3_600_000), timestampedMaps: timed.length,
        countedGaps, excludedGaps: gaps.length - countedGaps }
    : null;
  return { estimate, intervals };
}

export function formatPaceInterval(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** 5025000ms -> "1h 24m"; sub-hour -> "42m"; sub-minute -> "<1m". */
export function formatActiveTime(ms: number): string {
  const totalMin = Math.round(ms / 60_000);
  if (ms < 60_000) return '<1m';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
