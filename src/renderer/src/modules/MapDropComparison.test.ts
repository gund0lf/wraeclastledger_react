import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, useSessionStore } from '../store/useSessionStore';
import { parseMapClipboard } from '../utils/mapParser';
import { bestIndices, buildCompareColumn } from '../utils/sessionCompare';
import { DashboardModule } from './DashboardModule';

vi.mock('../store/useSessionStore', async (load) => {
  const store = await load<typeof import('../store/useSessionStore')>();
  return { ...store, useSessionKeys: () => store.useSessionStore.getState() };
});

const base = { ...parseMapClipboard('Item Class: Maps\nMap Tier: 16')!, id: 'map' };
const historical = { ...base, quantity: 100 };
const modern = { ...base, atlasDrops: 81, moreThreads: 35 };
const session = { id: 'run', name: 'Run', createdAt: '', settings: { ...DEFAULT_SETTINGS, leagueName: 'Covens' },
  lootItems: [], baselineItems: [], baselineTotal: 0 };
afterEach(() => useSessionStore.setState(useSessionStore.getInitialState(), true));

it('compares each observed stat using only maps that recorded it', () => {
  const mixed = buildCompareColumn({ ...session, maps: [historical, modern, base] });
  expect(mixed).toMatchObject({ avgQuant: 100, avgAtlasDrops: 81, avgMoreThreads: 35 });
  const zero = buildCompareColumn({ ...session, maps: [{ ...base, atlasDrops: 0 }] });
  expect(zero).toMatchObject({ avgQuant: null, avgAtlasDrops: 0, avgMoreThreads: null });
  expect([...bestIndices([zero, mixed], col => col.avgAtlasDrops)]).toEqual([1]);
});

it('shows historical Quantity alongside the five Covens base and projected tiles', () => {
  useSessionStore.setState({ settings: session.settings, maps: [historical, modern, base] });
  const text = renderToStaticMarkup(createElement(MantineProvider, null, createElement(DashboardModule)))
    .replace(/<[^>]+>/g, '');
  expect(text).toContain('Quantity100.0%');
  expect(text).toContain('Atlas Drops (copied)81.0%');
  expect(text.match(/Sync Atlas setup/g)).toHaveLength(1);
  expect(text).not.toContain('Copy report details');
  expect(text).not.toContain('≈');
  expect(text).toContain('RarityMissing');
  expect(text).toContain('Pack SizeMissing');
  expect(text).toContain('More MapsMissing');
  expect(text).toContain('More Threads (copied)35.0%');
});

it('renders the same observed bases as a Covens share with seven readable maps and an unreadable copy', () => {
  const readable = Array.from({ length: 7 }, (_, i) => ({ ...modern, explicitModCount: 6,
    rarity: i ? 100 : 101, packSize: i ? 60 : 57, moreCurrency: i ? 0 : 64, moreDivCards: i ? 0 : 40 }));
  for (const maps of [readable, [...readable, base]]) {
    useSessionStore.setState({ settings: session.settings, maps });
    const text = renderToStaticMarkup(createElement(MantineProvider, null, createElement(DashboardModule)))
      .replace(/<[^>]+>/g, '');
    expect(text).toContain('Rarity (copied)100.1%');
    expect(text).toContain('Pack Size (copied)59.6%');
    expect(text).toContain('Currency (observed)9.1%');
    expect(text).toContain('5.7%');
  }
});

it('keeps the historical Dashboard multiplier and labels for a prior league', () => {
  useSessionStore.setState({
    settings: { ...session.settings, leagueName: 'Allflame', smallNodesAllocated: 5 },
    maps: [{ ...historical, rarity: 32, packSize: 17, moreMaps: 15 }],
  });
  const text = renderToStaticMarkup(createElement(MantineProvider, null, createElement(DashboardModule)))
    .replace(/<[^>]+>/g, '');
  expect(text).toContain('Rarity32.0%→35.2%');
  expect(text).toContain('Pack Size17.0%→18.7%');
  expect(text).toContain('Maps15.0%→16.5%');
  expect(text).not.toContain('More Threads');
});
