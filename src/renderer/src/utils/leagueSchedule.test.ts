import { describe, expect, it, vi } from 'vitest';
import { adoptSchedule, scheduledEnd, scheduledLeague, sharingPending, validSchedule } from './leagueSchedule';
import { getActiveContext, setLeagueOverrideValue as setLeagueOverride } from './league';

describe('reviewed league schedule', () => {
  const end = '2020-01-01T22:00:00.000Z', start = '2020-01-03T22:00:00.000Z';
  const source = 'https://www.pathofexile.com/forum/view-thread/1';
  const transition = { league: 'Covens', endsAt: end, endSource: source, successor: 'Successor', startsAt: start, startSource: source };
  const record = { realm: 'poe1-pc-trade', revision: 1, transitions: [transition] };
  it('holds invalid dates, identities, chains and unofficial sources', () => {
    expect(validSchedule({ ...record, unexpected:true })).toBe(false);
    expect(validSchedule({ ...record, transitions:[{ ...transition, unexpected:true }] })).toBe(false);
    for (const change of [{ endsAt:'ambiguous' },{ successor:'COVENS' },{ successor:null },{ endSource:'https://example.com' }])
      expect(validSchedule({ ...record, transitions:[{ ...transition, ...change }] })).toBe(false);
  });
  it('rechecks the cached schedule at cutoff and successor start while the app stays open offline', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(end));
    vi.resetModules();
    const bridge = vi.fn().mockRejectedValue(new Error('offline'));
    const events = new EventTarget();
    vi.stubGlobal('window', Object.assign(events, { api:{ fetchLeagueSchedule: bridge } }));
    const current = await import('./leagueSchedule');
    current.adoptSchedule(record);
    const stop = current.watchLeagueSchedule();
    try {
      expect(current.scheduledEnd('Covens')).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(current.scheduledEnd('Covens')).toBe(true);
      expect(current.scheduledLeague()).toBeNull();
      vi.setSystemTime(Date.parse(start) - 5);
      events.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(5);
      expect(current.scheduledLeague()).toBe('Successor');
      expect(bridge.mock.calls.length).toBeGreaterThanOrEqual(4);
    } finally { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); }
  });
  it('honors the inclusive cutoff, the gap, the start, stale data and manual selection', async () => {
    adoptSchedule(record);
    expect(scheduledEnd('Covens', Date.parse(end))).toBe(false);
    expect(scheduledLeague(Date.parse(end))).toBeUndefined();
    expect(scheduledEnd(' COVENS ', Date.parse(end) + 1)).toBe(true);
    expect(scheduledLeague(Date.parse(start) - 1)).toBeNull();
    expect(scheduledLeague(Date.parse(start))).toBe('Successor');
    expect(sharingPending('Successor')).toBe(true);
    adoptSchedule({ ...record, transitions:[] });
    expect((await getActiveContext()).leagueName).toBe('');
    adoptSchedule({ ...record, revision: 2, transitions: [{ ...transition, league:'Example Previous League', successor:'Covens' }] });
    expect((await getActiveContext()).leagueName).toBe('Covens');
    setLeagueOverride('Manual');
    try { expect((await getActiveContext()).leagueName).toBe('Manual'); }
    finally { setLeagueOverride(null); }
  });
});
