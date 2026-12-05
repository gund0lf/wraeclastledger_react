import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, flushActiveSessionAutoSave, useSessionStore } from './useSessionStore';
import { InputDraft } from '../utils/inputDraft';
import { rollingQuotes } from '../utils/rollingPurchase';
import { investmentMarketFields } from '../utils/investmentMarket';
import { buildCovensShare } from '../utils/covensShare';
import { parsePriceEntry } from '../utils/priceUtils';
import { computeRollingSessionTotal } from '../utils/profit';
import { SESSION_PAYLOAD_STATE_KEYS } from '../repository/sessionPayloadCodec';

describe('input mutation boundaries', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    flushActiveSessionAutoSave();
    useSessionStore.setState({
      settings: { ...DEFAULT_SETTINGS, scarabs: DEFAULT_SETTINGS.scarabs.map((slot) => ({ ...slot })) },
      savedSessions: {}, activeSessionId: null, activeSessionName: null,
      maps: [], lootItems: [], baselineItems: [], baselineTotal: 0,
      manualLootItems: [], manualStatistics: {}, sessionNotes: '', discordTag: '',
    });
  });
  afterEach(() => {
    flushActiveSessionAutoSave();
    vi.useRealTimers();
  });

  it.each(rollingQuotes)('keeps the entered unit rate through quantity edits for %s', (qty, price) => {
    const state = useSessionStore.getState();
    const settings = () => useSessionStore.getState().settings;
    state.updateAdvSetting('advChaos', 1300);
    state.updateAdvSetting(qty, 300);
    state.setRollingPrice(price, 'x20');
    expect(settings()[price]).toBe(6000);
    state.updateAdvSetting(qty, 9999);
    expect(settings()[price]).toBe(199980);
    expect(computeRollingSessionTotal(settings(), 0)).toBe(201280);
    state.updateAdvSetting(qty, 0);
    expect(settings()[price]).toBe(0);
    state.updateAdvSetting(qty, 300);
    state.setRollingPrice(price, '6000');
    state.updateAdvSetting(qty, 9999);
    expect(settings()[price]).toBe(6000);
    state.setRollingPrice(price, 'x0');
    expect(settings().freeInvestmentPrices).toContain(price);
    state.setRollingPrice(price, '');
    expect(settings().freeInvestmentPrices).not.toContain(price);
    expect(settings().rollingUnitPrices?.[price]).toBeUndefined();
  });

  it('keeps every market-filled rolling quote when its quantity changes and shares the updated total', () => {
    const state = useSessionStore.getState();
    state.updateSetting('leagueName', 'Covens');
    for (const [qty] of rollingQuotes) state.updateAdvSetting(qty, 300);
    const next = { ...useSessionStore.getState().settings };
    const fields = investmentMarketFields(next, []).filter(field => field.type === 'Currency');
    expect(fields.map(field => field.name)).toEqual(rollingQuotes.map(([, , name]) => name));
    const prices = [1, 20, .004, .75];
    fields.forEach((field, i) => field.fill(next, prices[i]));
    useSessionStore.setState({ settings: next });
    expect(buildCovensShare(next, [])?.originator_purchase).toEqual({ bought: 300, total_paid_chaos: 6000 });
    for (const [qty] of rollingQuotes) state.updateAdvSetting(qty, 9999);
    const updated = useSessionStore.getState().settings;
    expect(rollingQuotes.map(([, key]) => updated[key])).toEqual([9999, 199980, 40, 7499.25]);
    expect(buildCovensShare(updated, [])?.originator_purchase).toEqual({ bought: 9999, total_paid_chaos: 199980 });
    expect(investmentMarketFields(updated, []).filter(field => field.type === 'Currency')).toHaveLength(0);
  });

  it('market fill skips manually entered totals and explicit free purchases', () => {
    const state = useSessionStore.getState();
    state.updateAdvSetting('advExalt', 300);
    state.updateAdvSetting('advOriginatorExalt', 300);
    state.setRollingPrice('advExaltPrice', '6000');
    state.setRollingPrice('advOriginatorExaltPrice', '0');
    state.updateAdvSetting('advExalt', 9999);
    const settings = useSessionStore.getState().settings;
    expect(investmentMarketFields(settings, []).filter(field => field.type === 'Currency')).toHaveLength(0);
    expect(settings.advExaltPrice).toBe(6000);
    expect(settings.freeInvestmentPrices).toContain('advOriginatorExaltPrice');
  });

  it('converts a Divine unit rate once and preserves sub-cent unit prices', () => {
    expect(parsePriceEntry('*0.25d', 178, 300)).toEqual({ total: 13350, unitPrice: 44.5 });
    expect(parsePriceEntry('x.004', 178, 300)).toEqual({ total: 1.2, unitPrice: .004 });
  });

  it('does not emit settings or preference changes for unchanged inputs', () => {
    const before = useSessionStore.getState();
    const notify = vi.fn();
    const unsubscribe = useSessionStore.subscribe(notify);
    try {
      before.updateSetting('baseMapCost', before.settings.baseMapCost);
      before.updateAdvSetting('advGemName', before.settings.advGemName);
      before.updateAdvSetting('advGemCount', before.settings.advGemCount);
      before.updateScarab(0, 'name', '');
      before.updateScarab(0, 'cost', 0);
      before.clearScarab(0);
      before.setDivinePriceManual(before.settings.divinePrice);
      before.setDiscordTag(before.discordTag);
      before.setSessionNotes(before.sessionNotes);
      expect(useSessionStore.getState()).toBe(before);
      expect(notify).not.toHaveBeenCalled();
    } finally { unsubscribe(); }
  });

  it('preserves existing Atlas invalidation and advanced split side effects on real edits', () => {
    const state = useSessionStore.getState();
    state.updateAdvSetting('advSplitPrice', 25);
    expect(useSessionStore.getState().settings.isSplitSession).toBe(true);
    state.updateAdvSetting('advSplitPrice', 0);
    expect(useSessionStore.getState().settings.isSplitSession).toBe(false);
    state.updateSetting('bestiaryAtlasSetup', { einharChance: 100 });
    state.updateSetting('atlasTreeUrl', 'https://pathofpathing.com/?v=changed');
    expect(useSessionStore.getState().settings.bestiaryAtlasSetup).toBeUndefined();
  });

  it.each(['scarab', 'gem'] as const)('%s typing schedules no session save until one deliberate commit', (kind) => {
    const state = useSessionStore.getState();
    const read = () => {
      const current = useSessionStore.getState();
      return {
        value: kind === 'scarab' ? current.settings.scarabs[0].name : current.settings.advGemName,
        scope: `${current.sessionNonce}:${current.activeSessionId ?? 'working'}`,
      };
    };
    const apply = (value: string) => kind === 'scarab'
      ? state.updateScarab(0, 'name', value) : state.updateAdvSetting('advGemName', value);
    // This is the production repository subscription's exact payload-change gate.
    const scheduled = vi.fn();
    const unsubscribe = useSessionStore.subscribe((next, previous) => {
      if (SESSION_PAYLOAD_STATE_KEYS.some((key) => next[key] !== previous[key])) scheduled();
    });
    try {
      const draft = new InputDraft(read(), String);
      const text = kind === 'scarab' ? 'Bestiary Scarab' : 'Empower';
      for (let i = 1; i <= text.length; i += 1) draft.edit(text.slice(0, i));
      expect(scheduled).not.toHaveBeenCalled();
      const value = draft.commit(read(), String);
      if (value !== undefined) apply(value);
      const duplicate = draft.commit(read(), String);
      if (duplicate !== undefined) apply(duplicate);
      expect(scheduled).toHaveBeenCalledTimes(1);
      expect(read().value).toBe(text);
      apply(text);
      expect(scheduled).toHaveBeenCalledTimes(1);
    } finally { unsubscribe(); }
  });

  it('still autosaves real edits and flushes them to the old session before a switch', () => {
    const state = useSessionStore.getState();
    state.saveAsNewSession('Input test');
    const id = useSessionStore.getState().activeSessionId!;
    state.updateScarab(0, 'name', 'Bestiary Scarab');
    state.updateScarab(0, 'cost', 15);
    state.updateAdvSetting('advGemName', 'Empower');
    vi.advanceTimersByTime(800);
    expect(useSessionStore.getState().savedSessions[id].settings).toMatchObject({
      advGemName: 'Empower', scarabs: [{ name: 'Bestiary Scarab', cost: 15 }, ...DEFAULT_SETTINGS.scarabs.slice(1)],
    });
    state.updateAdvSetting('advGemName', 'Enlighten');
    state.newSession();
    expect(useSessionStore.getState().savedSessions[id].settings.advGemName).toBe('Enlighten');
    expect(useSessionStore.getState().settings.advGemName).toBe('');
  });

  it('clears name and price once, and skips another clear', () => {
    const state = useSessionStore.getState();
    state.updateScarab(0, 'name', 'Bestiary Scarab');
    state.updateScarab(0, 'cost', 15);
    state.clearScarab(0);
    const cleared = useSessionStore.getState();
    expect(cleared.settings.scarabs[0]).toEqual({ name: '', cost: 0 });
    state.clearScarab(0);
    expect(useSessionStore.getState()).toBe(cleared);
  });
});
