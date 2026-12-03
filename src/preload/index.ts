import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { AUTHOR_HANDOFF_CHANNEL, type AuthorBridge } from '../shared/authorHandoff'
import { electronAPI } from '@electron-toolkit/preload'
import type { AtlasStatsReadResult } from '../shared/atlasStats'
import type { ClipboardBridgeStatus } from '../shared/protonClipboardBridge'
import type { TradeItemCatalog } from '../shared/manualLoot'
import type {
  OverlayAction,
  OverlayBounds,
  OverlayBoundsInteraction,
  OverlayPreferences,
  OverlayShortcutStatus,
  OverlaySnapshot,
} from '../shared/overlay'
import { createSessionRepositoryBridge } from './sessionRepositoryBridge'

type TradeParams = {
  league: string; minIIQ: number; minPack: number; minIIR: number;
  minCurrency: number; minScarabs: number; minMaps: number;
  minTier: number; corruptedFilter: 'any' | 'yes' | 'no';
  mapType: 'any' | 'regular' | '8mod' | 'nightmare' | 'originator';
  empowered: boolean; minDelirious: number;
  deliRewardTypes: string[]; brickExclusions: string[]; brickInclusions: string[];
};

type BrickMod = { id: string; label: string; summaryLabel?: string; regexTerm: string; category: 'regular' | 'nightmare'; familyId?: string; inclusionEligible?: boolean; affixLines?: string[]; tradeTexts: string[] };
type UnavailableBrickMod = { id: string; label: string; expectedCount: number; actualCount: number };
type BrickModResult = { mods: BrickMod[]; unavailable: UnavailableBrickMod[]; error: string | null };
type RepositoryFlushRequest = { requestId: string; mode: 'flush' | 'export-recovery' };
type RepositoryFlushResult = { requestId: string; ok: boolean; error?: string; recoveryDocument?: string };

const api = {
  csvFilePath: (file: File): string => webUtils.getPathForFile(file),
  revealLootCsv: (path: string): Promise<boolean> => ipcRenderer.invoke('loot:reveal-csv', path),
  authorHandoff: ((request) => ipcRenderer.invoke(AUTHOR_HANDOFF_CHANNEL, request)) as AuthorBridge,
  usesManagedOverlayBounds: process.platform === 'linux',
  sessionRepository: createSessionRepositoryBridge((channel, request) =>
    ipcRenderer.invoke(channel, request)),
  onSessionRepositoryFlushRequest: (callback: (request: RepositoryFlushRequest) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: RepositoryFlushRequest): void => callback(request)
    ipcRenderer.on('session-repository:flush-request', listener)
    return () => ipcRenderer.removeListener('session-repository:flush-request', listener)
  },
  completeSessionRepositoryFlush: (result: RepositoryFlushResult): void => {
    ipcRenderer.send('session-repository:flush-result', result)
  },
  syncOverlayPreferences: (preferences: OverlayPreferences): Promise<OverlayShortcutStatus> =>
    ipcRenderer.invoke('overlay:sync-preferences', preferences),
  setOverlayShortcutRecording: (token: string, recording: boolean): Promise<OverlayShortcutStatus> =>
    ipcRenderer.invoke('overlay:sync-preferences', null, token, recording),
  publishOverlaySnapshot: (snapshot: OverlaySnapshot): void => {
    ipcRenderer.send('overlay:snapshot', snapshot)
  },
  onOverlaySnapshot: (callback: (snapshot: OverlaySnapshot) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: OverlaySnapshot): void => callback(snapshot)
    ipcRenderer.on('overlay:snapshot', listener)
    return () => ipcRenderer.removeListener('overlay:snapshot', listener)
  },
  sendOverlayAction: (action: OverlayAction): void => { ipcRenderer.send('overlay:action', action) },
  onOverlayAction: (callback: (action: OverlayAction) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: OverlayAction): void => callback(action)
    ipcRenderer.on('overlay:action', listener)
    return () => ipcRenderer.removeListener('overlay:action', listener)
  },
  onOverlayBounds: (callback: (bounds: OverlayBounds) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, bounds: OverlayBounds): void => callback(bounds)
    ipcRenderer.on('overlay:bounds', listener)
    return () => ipcRenderer.removeListener('overlay:bounds', listener)
  },
  sendOverlayBoundsInteraction: (interaction: OverlayBoundsInteraction): void => {
    ipcRenderer.send('overlay:bounds-interaction', interaction)
  },
  onClipboardCapture: (callback: (text: string, token: string) => void): void => {
    ipcRenderer.on('on-clipboard-capture', (_event, text, token) => callback(text, token))
  },
  removeClipboardListener: (): void => { ipcRenderer.removeAllListeners('on-clipboard-capture') },
  onClipboardBridgeStatus: (callback: (status: ClipboardBridgeStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: ClipboardBridgeStatus): void => {
      callback(status)
    }
    ipcRenderer.on('on-clipboard-bridge-status', listener)
    return () => ipcRenderer.removeListener('on-clipboard-bridge-status', listener)
  },
  removeClipboardBridgeStatusListener: (): void => {
    ipcRenderer.removeAllListeners('on-clipboard-bridge-status')
  },
  getClipboardBridgeStatus: (): Promise<ClipboardBridgeStatus> =>
    ipcRenderer.invoke('clipboard:get-bridge-status'),
  encodeDiscordShare: (payloadJson: string): Promise<{ token: string | null; error: string | null }> =>
    ipcRenderer.invoke('discord-share:brotli-encode', payloadJson),
  decodeDiscordShare: (token: string): Promise<{ payloadJson: string | null; error: string | null }> =>
    ipcRenderer.invoke('discord-share:brotli-decode', token),
  // WP13: renderer drives the main-process clipboard polling lifecycle.
  setClipboardWatch: (on: boolean, token?: string): void => { ipcRenderer.send('clipboard:set-watch', on, token) },
  searchMapsOnTrade: (params: TradeParams): Promise<{ url: string | null; error: string | null }> =>
    ipcRenderer.invoke('trade:search-maps', params),
  getBrickMods: (): Promise<BrickModResult> => ipcRenderer.invoke('trade:get-brick-mods'),
  fetchCurrencyOverview: (league: string): Promise<{ lines: { id: string; primaryValue?: number }[] | null; error: string | null }> =>
    ipcRenderer.invoke('poeninja:currency-overview', league),
  fetchEconomyIcons: (family: 'exchange' | 'stash', league: string, type: string): Promise<{ icons: { name: string; icon: string }[] | null; slugs: string[]; names: string[]; prices?: { name: string; chaos: number }[]; status?: number; retryAfter?: string | null; error: string | null }> =>
    ipcRenderer.invoke('poeninja:economy-icons', family, league, type),
  fetchTradeItemCatalog: (): Promise<{ catalog: TradeItemCatalog; error: string | null }> =>
    ipcRenderer.invoke('poe:trade-item-catalog'),
  // League-override dropdown data (league.ts fetchSelectableLeagues).
  fetchLeagueIndex: (): Promise<{ leagues: string[] | null; error: string | null }> =>
    ipcRenderer.invoke('poeninja:league-index'),
  // Game-data manifest disk cache (utils/gameData.ts loader, rollover step 2).
  fetchLeagueSchedule: (baseUrl: string): Promise<unknown> => ipcRenderer.invoke('gamedata:fetch-schedule', baseUrl),
  readGameDataCache: (): Promise<{ manifest: unknown | null; error: string | null }> =>
    ipcRenderer.invoke('gamedata:read-cache'),
  writeGameDataCache: (manifest: unknown): Promise<{ ok: boolean; error: string | null }> =>
    ipcRenderer.invoke('gamedata:write-cache', manifest),
  fetchGameDataLatest: (baseUrl: string): Promise<{ payload: { revision: number; manifest: unknown } | null; error: string | null }> =>
    ipcRenderer.invoke('gamedata:fetch-latest', baseUrl),
  readAtlasTreeStats: (url: string): Promise<AtlasStatsReadResult> =>
    ipcRenderer.invoke('atlas-tree:read-stats', url),
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) { console.error(error) }
} else {
  // @ts-ignore -- non-isolated fallback: window typing doesn't know these globals
  window.electron = electronAPI
  // @ts-ignore -- same as above
  window.api = api
}
