import { ElectronAPI } from '@electron-toolkit/preload'
import type { AuthorBridge } from '../shared/authorHandoff'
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
import type { SessionRepositoryBridge } from './sessionRepositoryBridge'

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

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      csvFilePath: (file: File) => string
      revealLootCsv: (path: string) => Promise<boolean>
      authorHandoff: AuthorBridge
      usesManagedOverlayBounds: boolean
      sessionRepository: SessionRepositoryBridge
      onSessionRepositoryFlushRequest: (callback: (request: RepositoryFlushRequest) => void) => () => void
      completeSessionRepositoryFlush: (result: RepositoryFlushResult) => void
      syncOverlayPreferences: (preferences: OverlayPreferences) => Promise<OverlayShortcutStatus>
      setOverlayShortcutRecording: (token: string, recording: boolean) => Promise<OverlayShortcutStatus>
      publishOverlaySnapshot: (snapshot: OverlaySnapshot) => void
      onOverlaySnapshot: (callback: (snapshot: OverlaySnapshot) => void) => () => void
      sendOverlayAction: (action: OverlayAction) => void
      onOverlayAction: (callback: (action: OverlayAction) => void) => () => void
      onOverlayBounds: (callback: (bounds: OverlayBounds) => void) => () => void
      sendOverlayBoundsInteraction: (interaction: OverlayBoundsInteraction) => void
      onClipboardCapture:  (callback: (text: string, token: string) => void) => void
      removeClipboardListener: () => void
      onClipboardBridgeStatus: (callback: (status: ClipboardBridgeStatus) => void) => () => void
      removeClipboardBridgeStatusListener: () => void
      getClipboardBridgeStatus: () => Promise<ClipboardBridgeStatus>
      encodeDiscordShare: (payloadJson: string) => Promise<{ token: string | null; error: string | null }>
      decodeDiscordShare: (token: string) => Promise<{ payloadJson: string | null; error: string | null }>
      setClipboardWatch:   (on: boolean, token?: string) => void
      searchMapsOnTrade:   (params: TradeParams) => Promise<{ url: string | null; error: string | null }>
      getBrickMods:        () => Promise<BrickModResult>
      fetchCurrencyOverview: (league: string) => Promise<{ lines: { id: string; primaryValue?: number }[] | null; error: string | null }>
      fetchEconomyIcons: (family: 'exchange' | 'stash', league: string, type: string) => Promise<{ icons: { name: string; icon: string }[] | null; slugs: string[]; names: string[]; prices?: { name: string; chaos: number }[]; status?: number; retryAfter?: string | null; error: string | null }>
      fetchTradeItemCatalog: () => Promise<{ catalog: TradeItemCatalog; error: string | null }>
      fetchLeagueIndex: () => Promise<{ leagues: string[] | null; error: string | null }>
      fetchLeagueSchedule: (baseUrl: string) => Promise<unknown>
      readGameDataCache: () => Promise<{ manifest: unknown | null; error: string | null }>
      writeGameDataCache: (manifest: unknown) => Promise<{ ok: boolean; error: string | null }>
      fetchGameDataLatest: (baseUrl: string) => Promise<{ payload: { revision: number; manifest: unknown } | null; error: string | null }>
      readAtlasTreeStats: (url: string) => Promise<AtlasStatsReadResult>
    }
  }
}
