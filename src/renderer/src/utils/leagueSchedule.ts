import { useSyncExternalStore } from 'react';
import { STRATEGY_API_URL } from './strategyConstants';
import { normalizeLeagueKey } from './retrospectives';
import { BUNDLED_MANIFEST } from '../../../shared/gameData/manifest';

interface Transition {
  league: string;
  endsAt: string;
  endSource: string;
  successor: string | null;
  startsAt: string | null;
  startSource: string | null;
}
interface Schedule { realm: 'poe1-pc-trade'; revision: number; transitions: Transition[] }
const cacheKey = 'wledger.league-schedule.v1';
const listeners = new Set<() => void>();
let generation = 0;
const notify = () => { generation++; for (const listener of listeners) listener(); };

function official(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['api.pathofexile.com', 'www.pathofexile.com'].includes(url.hostname) && !url.username && !url.password && !url.port;
  } catch { return false; }
}
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const name = (value: unknown): value is string => typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= 80
  && !Array.from(value).some(ch => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127) && !/hardcore|ruthless|solo self.found|\bssf\b|^standard$/i.test(value);
function hasOnlyFields(value: unknown, fields: string[]) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.prototype.hasOwnProperty.call(value, field));
}
export function validSchedule(value: unknown): value is Schedule {
  if (!hasOnlyFields(value, ['realm', 'revision', 'transitions'])) return false;
  const s = value as Schedule;
  if (s.realm !== 'poe1-pc-trade' || !Number.isSafeInteger(s.revision) || s.revision < 1 || !Array.isArray(s.transitions) || s.transitions.length > 100) return false;
  const seen = new Set<string>();
  return s.transitions.every((t, i) => {
    if (!hasOnlyFields(t, ['league', 'endsAt', 'endSource', 'successor', 'startsAt', 'startSource'])) return false;
    if (!t || !name(t.league) || seen.has(normalizeLeagueKey(t.league)) || !date(t.endsAt) || !official(t.endSource)) return false;
    seen.add(normalizeLeagueKey(t.league));
    const previous = s.transitions[i - 1];
    if (previous && (previous.successor !== t.league || !previous.startsAt || previous.startsAt >= t.endsAt)) return false;
    return t.successor === null ? t.startsAt === null && t.startSource === null
      : name(t.successor) && !seen.has(normalizeLeagueKey(t.successor)) && date(t.startsAt) && t.startsAt >= t.endsAt && official(t.startSource);
  });
}
function cached(): Schedule | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(cacheKey) ?? 'null');
    return validSchedule(value) ? value : null;
  } catch { return null; }
}
let schedule = cached();

export function adoptSchedule(value: unknown) {
  if (!validSchedule(value) || (schedule && value.revision <= schedule.revision)) return;
  schedule = value;
  try { localStorage.setItem(cacheKey, JSON.stringify(value)); } catch { /* The in-memory schedule still applies. */ }
  notify();
}
export function scheduledEnd(league: string, now = Date.now()) {
  return !!schedule?.transitions.some(t => normalizeLeagueKey(t.league) === normalizeLeagueKey(league) && now > Date.parse(t.endsAt));
}
/** undefined leaves existing detection in charge; null is the interval between leagues. */
export function scheduledLeague(now = Date.now()): string | null | undefined {
  const past = schedule?.transitions.filter(t => now > Date.parse(t.endsAt));
  const transition = past?.[past.length - 1];
  if (!transition) return undefined;
  return transition.startsAt && now >= Date.parse(transition.startsAt) ? transition.successor : null;
}
/** Fresh sessions may seed a tree only when this desktop has rules for it. */
export function scheduledSessionLeague(now = Date.now()) {
  const league = scheduledLeague(now);
  return league && !BUNDLED_MANIFEST.leagueRules?.[league]?.atlasTreeVersion ? null : league;
}
export { endedMessage } from '../../../shared/leagueEnd';
export function sharingPending(league: string) {
  return !!league && schedule?.transitions.some(t => t.successor === league) && league !== 'Covens';
}
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const snapshot = () => generation;
export const useLeagueSchedule = () => useSyncExternalStore(subscribe, snapshot, snapshot);

export function watchLeagueSchedule() {
  let stopped = false;
  let active = false;
  let timer: ReturnType<typeof setTimeout>;
  function arm() {
    clearTimeout(timer);
    const now = Date.now();
    const boundaries = schedule?.transitions.flatMap(t => [Date.parse(t.endsAt) + 1, t.startsAt ? Date.parse(t.startsAt) : 0]) ?? [];
    const delay = Math.min(300_000, ...boundaries.filter(n => n > now).map(n => n - now));
    timer = setTimeout(refresh, delay);
  }
  async function refresh() {
    if (stopped) return;
    notify();
    arm();
    if (active) return;
    active = true;
    try {
      const result = await window.api.fetchLeagueSchedule?.(STRATEGY_API_URL);
      if (!stopped) adoptSchedule(result);
    } catch { /* The last verified schedule remains usable offline. */ }
    finally { active = false; if (!stopped) arm(); }
  }
  void refresh();
  window.addEventListener('focus', refresh);
  return () => { stopped = true; clearTimeout(timer); window.removeEventListener('focus', refresh); };
}
