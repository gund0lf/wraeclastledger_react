import type { RareMapPreset } from '../utils/rareMapPresets';
import { create } from 'zustand';
import { emptyAuthorPreferences, parseAuthorPreferences, type AuthorPreferences } from '../../../shared/authorRecognition';
import { useShallow } from 'zustand/react/shallow';
import { MapData, SessionSettings, LootItem, ManualLootItem, ManualSessionStatistics, ManualRunTimer, SavedSession, ScarabSlot, ScarabPreset, RegexSet, ExclusionPreset, LeagueCloseouts } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { newSessionAtlasUrl } from '../utils/atlasUrl';
import { rollingQuotes, rollingTotal, withRollingPrice, type RollingPriceKey } from '../utils/rollingPurchase';
import { DIVINE_PRICE_COOLDOWN_MS, divinePriceCooldownRemaining, requestDivinePrice, sanitizeExclusionTerms } from '../utils/priceUtils';
import { confirmedLeagueSync, currentLeagueSync, getCurrentLeague, leagueFallbackSince, normalizeLeagueOverride, setLeagueOverrideValue } from '../utils/league';
import { ModGroupState, cloneDefaultGroups } from '../utils/regexBuilderPresets';
import { isRetrospectiveLeague, normalizeLeagueKey } from '../utils/retrospectives';
import { confirmedMapEncounters } from '../utils/mapParser';
import { MAP_DEVICE_SLOT_COUNT } from '../../../shared/mapDevice';
import { sanitizeBrickInclusionEntries } from '../../../shared/brickMods';
import type {
  RepositoryCheckpointSummary,
  RepositorySessionSummary,
  SessionLifecycle,
} from '../../../shared/sessionRepositoryIpc';
import {
  addManualAtlasAnomalyCount as addManualAtlasAnomalyCountValue,
  addManualMercenaryCount as addManualMercenaryCountValue,
  categoryHasRunStatisticsObservation,
  clearRunStatisticsSetupCategory,
  cloneManualStatistics,
  normalizeLocalManualStatistics,
  recordRunStatisticsSetupContext,
  setManualMercenaryCount as setManualMercenaryCountValue,
  setManualAtlasAnomalyCount as setManualAtlasAnomalyCountValue,
  setManualStatistic as setManualStatisticValue,
  setBeastStatisticsInfoDismissed as setBeastStatisticsInfoDismissedValue,
  setManualStatisticsInfoDismissed as setManualStatisticsInfoDismissedValue,
  type ManualStatisticField,
} from '../utils/manualStatistics';
import {
  EMPTY_MANUAL_RUN_TIMER,
  finishManualRunTimer as finishManualRunTimerValue,
  heartbeatManualRunTimer as heartbeatManualRunTimerValue,
  normalizeManualRunTimer,
  pauseManualRunTimer as pauseManualRunTimerValue,
  startManualRunTimer as startManualRunTimerValue,
} from '../utils/manualRunTimer';
import {
  DEFAULT_OVERLAY_PREFERENCES,
  normalizeOverlayPreferences,
  type OverlayPreferences,
  type OverlayShortcutStatus,
} from '../../../shared/overlay';
import {
  normalizeLootCurrencyMode,
  type LootCurrencyMode,
} from '../utils/currencyDisplay';
import {
  type SessionMutationOrigin,
  withAutomaticSessionMutation,
} from '../utils/sessionMutationOrigin';

/** Closed legacy-browser-store schema ceiling for the WP14 extraction path. */
export { LEGACY_STORE_VERSION } from '../../../shared/sessionMigration';

export interface SessionRepositoryActions {
  flush: () => Promise<void>;
  nameCurrent: (name: string) => Promise<void>;
  loadNamed: (id: string) => Promise<void>;
  deleteNamed: (id: string) => Promise<void>;
  renameNamed: (id: string, name: string) => Promise<void>;
  startWorking: () => Promise<void>;
  importNamed: (sessions: SavedSession[], conflictMode: 'skip' | 'overwrite') => Promise<void>;
  checkpointBeforeDestructive: () => void;
}

let repositoryActions: SessionRepositoryActions | null = null;

// Transient request ownership, never session data or repository state.
let divineInitSequence = 0;
let latestApplicableDivineInit = 0;
let divineManualEditSequence = 0;
let divineContextEditSequence = 0;
// A manual price edit or a spent automatic retry closes this session's retry window.
let closedDivineRetryNonce: number | undefined;

export function configureSessionRepositoryActions(actions: SessionRepositoryActions | null): void {
  repositoryActions = actions;
}

// Exported for useSessionStore.migrate.test.ts — not for component use.
export const DEFAULT_SETTINGS: SessionSettings = {
  divinePrice: 0,
  chiselUsed: false, chiselType: '', chiselPrice: 0,
  mapType: '6-mod', isSplitSession: false,
  multiplyingModifiersAllocated: false, fragmentCountOverride: null,
  smallNodesAllocated: 0, mountingModifiers: false,
  baseMapCost: 0,
  scarabs: Array(MAP_DEVICE_SLOT_COUNT).fill(null).map(() => ({ name: '', cost: 0 })),
  atlasBonus: false,  // Atlas Bonus session snapshot. Seeded per-league from atlasBonusByLeague on a new live session; per-league progress is top-level, not here.
  leagueName: '',      // auto-populated on startup via poe.ninja
  atlasDetectedTags: [],
  advChaos: 0,
  advExalt: 0, advExaltPrice: 0,
  advScour: 0, advScourPrice: 0,
  advAlch: 0, advAlchPrice: 0,
  advDeliOrbType: '', advDeliOrbQtyPerMap: 0, advDeliOrbPriceEach: 0,
  advSplitPrice: 0,
  advAstrolabeType: '', advAstrolabePrice: 0, advAstrolabeCount: 0,
  advGemCount: 0, advGemBuyPrice: 0, advGemSellPrice: 0, advGemName: '',
  regexExclusions: [],
  regexInclusions: [],
  atlasTreeUrl: newSessionAtlasUrl(),
  atlasPoints: null, atlasPointsMax: null, // captured by AtlasTreeModule; null = no tree read yet
  // Versioning client half: null = normal session; uuid = update run (see types/index.ts)
  updateTargetStrategyId: null, updateTargetStrategyName: null,
  // Evidence targeting is an atomic four-field record, mutually exclusive
  // with update targeting. Additive fields need no store-version bump.
  evidenceTargetStrategyId: null, evidenceTargetStrategyName: null,
  evidenceTargetExpectedRevision: null, evidenceTargetSetupFingerprint: null,
};

// v16: user-scoped fields lifted OUT of SessionSettings so loadSession can
// never revert them to a saved session's historical values.
const DEFAULT_DISCORD_TAG = '';
const DEFAULT_REGEX_SETS: RegexSet[] = [];

/** Closed compatibility no-op. Phase 4 has no Zustand/localStorage writer. */
export function flushPersist(): void {
  // Kept only so legacy migration tests and old imports fail closed instead of
  // reaching for browser persistence after the files-authoritative cutover.
}

/** Strip rawText from a MapData before persisting — flags are materialised first so re-detection on load still works. */
function stripRawText(m: MapData): MapData {
  const raw = m.rawText ?? '';
  const confirmedEncounters = confirmedMapEncounters(m);
  // Ensure subtype flags are populated before discarding rawText
  const patched: MapData = {
    ...m,
    ...(confirmedEncounters && { confirmedEncounters }),
    isOriginator:      m.isOriginator      || raw.includes("Originator's Memories"),
    isEmpoweredMirage: m.isEmpoweredMirage  || raw.includes('Empowered Mirage which covers the entire Map'),
    isNightmare:       m.isNightmare        || raw.includes('Nightmare Map'),
    isCorrupted:       m.isCorrupted        || /\bCorrupted\b/.test(raw),
  };
  delete patched.rawText;
  return patched;
}

/** v17 -> v18: the old count conflated node allocation with fragment usage.
 * The legacy Atlas Calc slider was bounded to 1..5 (with 0 meaning off), so
 * carrying its positive value verbatim cannot exceed the current device cap.
 * Carry it before defaults fill so historical sessions retain exact math. */
function migrateMultiplyingModifiers(settings: Record<string, unknown>): void {
  if (
    settings['multiplyingModifiersAllocated'] === undefined
    && settings['fragmentCountOverride'] === undefined
  ) {
    const legacyCount = settings['fragmentsUsed'];
    const hasLegacyCount = typeof legacyCount === 'number' && legacyCount > 0;
    settings['multiplyingModifiersAllocated'] = hasLegacyCount;
    settings['fragmentCountOverride'] = hasLegacyCount ? legacyCount : null;
  }
  delete settings['fragmentsUsed'];
}

export function migrateLegacyStore(persisted: any): any {
  // v14→v15: replace investmentNeutralization === -1 sentinel with explicit investmentDismissed boolean
  if (persisted?.investmentNeutralization === -1) {
    persisted.investmentNeutralization = 0;
    persisted.investmentDismissed = true;
  }
  if (persisted?.investmentDismissed === undefined) {
    persisted.investmentDismissed = false;
  }

  const s = persisted?.settings ?? {};
  const defaults = DEFAULT_SETTINGS as Record<string, any>;
  const merged: Record<string, any> = { ...s };
  // v13→v14: mirageBonus renamed to atlasBonus — carry the old value over if
  // present. MUST run BEFORE the defaults fill: the fill sets atlasBonus to the
  // default (false), which made the old carry-after-fill dead code (bug found
  // by useSessionStore.migrate.test.ts, fixed 2026-07-03).
  if (merged['mirageBonus'] !== undefined && merged['atlasBonus'] === undefined) {
    merged['atlasBonus'] = merged['mirageBonus'];
  }
  delete merged['mirageBonus'];
  migrateMultiplyingModifiers(merged);
  for (const key of Object.keys(defaults)) {
    if (merged[key] === undefined) merged[key] = defaults[key];
  }
  delete merged['advAstrolabeTotalCost'];
  delete merged['advAstrolabeTotalCount'];
  // v15→v16: discordTag + regexSets lifted from SessionSettings to TOP-LEVEL
  // store state (loadSession used to revert them to the saved session's
  // historical values). Lift the values, then drop the settings-level keys.
  if (persisted?.discordTag === undefined) {
    persisted.discordTag = typeof merged['discordTag'] === 'string' ? merged['discordTag'] : DEFAULT_DISCORD_TAG;
  }
  if (persisted?.regexSets === undefined) {
    persisted.regexSets = Array.isArray(merged['regexSets']) ? merged['regexSets'] : DEFAULT_REGEX_SETS;
  }
  delete merged['discordTag'];
  delete merged['regexSets'];
  // v15→v16: stored rollingCostPerMap removed — it froze at the map count of
  // the last Advanced Costs edit; the live value comes from computeRollingSessionTotal.
  delete merged['rollingCostPerMap'];

  // v16→v17: Atlas Bonus becomes per-league (top-level atlasBonusByLeague).
  // One-time seed: carry the legacy boolean into the map ONLY from a genuinely
  // LIVE unsaved session (activeSessionId null) and only when it was ON and its
  // league is known — a stale historical session that happened to be open must
  // NOT define the current league's progress, and legacy OFF stays absent so the
  // one-time prompt can still appear. Saved sessions are never rewritten.
  if (persisted?.atlasBonusByLeague === undefined) {
    const seeded: Record<string, boolean> = {};
    const liveUnsaved = persisted?.activeSessionId == null;
    const legacyLeague = typeof merged['leagueName'] === 'string' ? merged['leagueName'] : '';
    if (liveUnsaved && merged['atlasBonus'] === true && legacyLeague) {
      seeded[legacyLeague] = true;
    }
    persisted.atlasBonusByLeague = seeded;
  }

  // Sanitize regexExclusions — remove any corrupted entries that contain full regex fragments
  if (Array.isArray(merged['regexExclusions'])) {
    merged['regexExclusions'] = sanitizeExclusionTerms(merged['regexExclusions']);
  }
  if (Array.isArray(merged['regexInclusions'])) {
    merged['regexInclusions'] = sanitizeBrickInclusionEntries(merged['regexInclusions']);
  }

  // Sanitize defaultExclusionPreset too
  if (Array.isArray(persisted?.defaultExclusionPreset)) {
    persisted.defaultExclusionPreset = sanitizeExclusionTerms(persisted.defaultExclusionPreset);
  }
  persisted.defaultInclusionPreset = Array.isArray(persisted?.defaultInclusionPreset)
    ? sanitizeBrickInclusionEntries(persisted.defaultInclusionPreset)
    : [];

  const savedSessions: Record<string, any> = persisted?.savedSessions ?? {};
  for (const id of Object.keys(savedSessions)) {
    const ss = savedSessions[id].settings ?? {};
    const mergedSs: Record<string, any> = { ...ss };
    // v13→v14 carry for saved sessions — same before-the-fill ordering as above
    if (mergedSs['mirageBonus'] !== undefined && mergedSs['atlasBonus'] === undefined) {
      mergedSs['atlasBonus'] = mergedSs['mirageBonus'];
    }
    delete mergedSs['mirageBonus'];
    migrateMultiplyingModifiers(mergedSs);
    for (const key of Object.keys(defaults)) {
      if (mergedSs[key] === undefined) mergedSs[key] = defaults[key];
    }
    delete mergedSs['advAstrolabeTotalCost'];
    delete mergedSs['advAstrolabeTotalCount'];
    // v15→v16: saved sessions lose the user-scoped keys too — loadSession
    // spreads session.settings, so leftovers would resurrect them as strays.
    delete mergedSs['discordTag'];
    delete mergedSs['regexSets'];
    delete mergedSs['rollingCostPerMap'];
    // Sanitize saved session regexExclusions
    if (Array.isArray(mergedSs['regexExclusions'])) {
      mergedSs['regexExclusions'] = sanitizeExclusionTerms(mergedSs['regexExclusions']);
    }
    if (Array.isArray(mergedSs['regexInclusions'])) {
      mergedSs['regexInclusions'] = sanitizeBrickInclusionEntries(mergedSs['regexInclusions']);
    }
    savedSessions[id] = { ...savedSessions[id], settings: mergedSs };
  }

  return { ...persisted, settings: merged as SessionSettings, savedSessions };
}

// Closed compatibility alias for fixture/tests that still exercise the legacy
// v18 adapter. It is not a forward repository migration axis.
export const migrateState = migrateLegacyStore;

export interface SessionState {
  authorPreferences: AuthorPreferences;
  setAuthorPreferences: (value: AuthorPreferences) => void;
  maps: MapData[];
  lootItems: LootItem[];
  csvSources: import('../types').CsvSources;
  setCsvSources: (sources: import('../types').CsvSources) => void;
  baselineItems: LootItem[];
  baselineTotal: number;
  manualLootItems: ManualLootItem[];
  manualStatistics: ManualSessionStatistics;
  manualRunTimer: ManualRunTimer;
  manualTimerRecoveryMs: number | null;
  settings: SessionSettings;
  // v16: user-scoped, survive loadSession/newSession untouched
  discordTag: string;   // used to highlight own strategies in the browser
  regexSets: RegexSet[];
  // Manual league override (rollover plan D4/D5): null = auto-detect. User-scoped,
  // top-level + additive (persist shallow-merge defaults it to null — no migration).
  // Mirrored into utils/league.ts module state (seeded below + on every set).
  leagueOverride: string | null;
  // Atlas Bonus per-league progress (user-scoped, top-level so it never rewrites
  // saved-session history). Key = league name. Absent = not handled this league
  // (prompt-eligible); true = enabled; false = deliberately off/dismissed. A new
  // LIVE session seeds settings.atlasBonus from the ACTIVE league's value (?? false);
  // loaded historical sessions keep their own snapshot untouched. Additive
  // top-level; a one-time v17 migration seeds a legacy live-session value.
  atlasBonusByLeague: Record<string, boolean>;
  // Local Personal-retrospective markers. The normalized league key is
  // permanent cross-repo identity; session payloads remain in repository
  // records and are never copied into this preference index.
  retrospectiveCloseouts: LeagueCloseouts;
  // Transient: a new live session was created before the active league was known,
  // so its Atlas Bonus still needs seeding once detection resolves — but only if
  // the user hasn't already made a choice (which clears this). Never seeds under
  // an unknown/fallback league.
  pendingAtlasBonusSeed: boolean;
  // Transient: the user set Atlas Bonus BEFORE the active league was confirmed.
  // null = no such pending choice. On confirmation, this value is written to the
  // resolved league's map (so a pre-confirmation choice is retained, not lost to
  // the live session only). Mutually exclusive with pendingAtlasBonusSeed.
  pendingAtlasBonusValue: boolean | null;
  // Set the Atlas Bonus for the CURRENT session; for a live session it also
  // records the choice under the active league (when known) and clears any
  // pending seed. Historical sessions only change their own snapshot.
  setAtlasBonus: (value: boolean) => void;
  setPersonalLeagueCloseout: (leagueName: string, cutoffUtc: string) => void;
  removePersonalLeagueCloseout: (leagueName: string) => void;
  // WP8: Regex Builder workspace — user-scoped preference, survives
  // loadSession/newSession (not in SessionSettings, not a session snapshot).
  // Additive top-level + no partialize => persist's shallow merge defaults it
  // to cloneDefaultGroups() for old stores (no migration needed).
  rareMapPresets: RareMapPreset[];
  saveRareMapPreset: (preset: RareMapPreset) => void;
  regexBuilderGroups: ModGroupState[];
  isWatching: boolean;
  activeSessionId: string | null;
  activeSessionName: string | null;
  sessionNonce: number; // bumps on every newSession() so the UI can detect a fresh session even when activeSessionId stays null (unsaved -> unsaved)
  scarabPresets: ScarabPreset[];
  sessionNotes: string;
  // Epoch ms of the last successful divine-price fetch. Top-level legacy/user
  // preference metadata retained for repository compatibility and quote
  // provenance; an authored session price is never auto-refreshed by age.
  divinePriceFetchedAt: number;
  investmentNeutralization: number; // amount added back to lootGain from auto-detected investment losses
  investmentDismissed: boolean;      // true when user dismissed the detection banner without neutralising
  // WP7: first-run onboarding card dismissed. Top-level + additive - persist's
  // shallow merge defaults it to false for old stores (no migration needed).
  onboardingDismissed: boolean;
  // User-scoped presentation preference shared by every repeated loot table.
  // Session accounting remains authored in chaos; this only selects the view.
  lootCurrencyMode: LootCurrencyMode;
  // Persistent default exclusion preset — applied to fresh sessions and strategy loads
  defaultExclusionPreset: string[];
  // Persistent curated inclusions — applied alongside the default exclusions.
  defaultInclusionPreset: string[];
  // Named exclusion presets for rotation (Sad 2026-07-09). User-scoped,
  // top-level + additive — persist's shallow merge defaults [] (no migration).
  exclusionPresets: ExclusionPreset[];
  overlayPreferences: OverlayPreferences;
  setOverlayPreferences: (patch: Partial<OverlayPreferences>) => void;
  overlayShortcutStatus: OverlayShortcutStatus | null;
  setOverlayShortcutStatus: (status: OverlayShortcutStatus | null) => void;
  // Loaded strategy preview
  loadedStrategyInfo: {
    authorName: string;
    runRegex: string; slamRegex?: string;
    mapType?: string;
  } & ({ kind?: 'run'; mapCount: number; avgQuant: number; avgRarity: number; avgPack: number; avgCurr: number }
    | { kind: 'setup' }) | null;
  repositoryStatus: 'dormant' | 'loading' | 'ready' | 'failed';
  repositoryError: string | null;
  repositorySessions: RepositorySessionSummary[];
  repositorySizeBytes: number;
  currentGeneration: number | null;
  currentSessionIdentity: string | null;
  preferencesGeneration: number | null;
  layoutGeneration: number | null;
  saveStatus: 'idle' | 'saving' | 'saved' | 'failed';
  saveError: string | null;
  sessionLifecycle: SessionLifecycle;
  liveSessionId: string | null;
  activationCheckpointNotice: RepositoryCheckpointSummary | null;
  historyStoragePressure: boolean;

  addMap: (map: Omit<MapData, 'id'>) => void;
  removeMap: (id: string) => void;
  undoLastMap: () => void;
  clearMaps: () => void;
  clearSession: () => void;
  dismissActivationCheckpointNotice: () => void;
  toggleWatch: () => void;
  updateSetting: <K extends keyof SessionSettings>(
    key: K,
    value: SessionSettings[K],
    origin?: SessionMutationOrigin,
  ) => void;
  updateAdvSetting: <K extends keyof SessionSettings>(key: K, value: SessionSettings[K]) => void;
  setRollingPrice: (key: RollingPriceKey, entry: string) => void;
  updateScarab: (index: number, field: keyof ScarabSlot, value: string | number) => void;
  clearScarab: (index: number) => void;
  setLootItems: (items: LootItem[], source?: import('../types').CsvSource) => void;
  setBaselineItems: (items: LootItem[], source?: import('../types').CsvSource) => void;
  setBaselineTotal: (total: number) => void;
  toggleLootItemExcluded: (id: string) => void;
  addManualLootItem: (item: Omit<ManualLootItem, 'id'>) => void;
  updateManualLootItem: (id: string, item: Omit<ManualLootItem, 'id'>) => void;
  removeManualLootItem: (id: string) => void;
  clearLoot: () => void;
  setManualStatistic: (field: ManualStatisticField, value: number | null) => void;
  setRunStatisticsInfoDismissed: (dismissed: boolean) => void;
  setBeastStatisticsInfoDismissed: (dismissed: boolean) => void;
  addManualAtlasAnomalyCount: (name: string, amount: number) => void;
  setManualAtlasAnomalyCount: (name: string, count: number | null) => void;
  addManualMercenaryCount: (archetype: string, amount: number) => void;
  setManualMercenaryCount: (archetype: string, count: number | null) => void;
  clearManualStatistics: () => void;
  startManualTimer: () => void;
  pauseManualTimer: () => void;
  finishManualTimer: () => void;
  resetManualTimer: () => void;
  heartbeatManualTimer: () => void;
  setManualTimerElapsed: (milliseconds: number) => void;
  resolveManualTimerRecovery: (includeGap: boolean) => void;
  // initDivinePrice: cooldown-gated by default. Pass { force: true } to bypass
  // the 60s cooldown — used by the manual refresh button in InvestmentModule.
  // HISTORICAL-SESSION PROTECTION (rollover plan Phase 1.5, 2026-07-11): a
  // LOADED saved session (activeSessionId set) is historical data and is
  // NEVER auto-repriced — same league or not; prices move within a league
  // too. Only the explicit reprice confirmation flow passes
  // { repriceLoaded: true }, and even then leagueName stays untouched
  // (league is session provenance, never a side effect of a price quote).
  initDivinePrice: (opts?: { force?: boolean; repriceLoaded?: boolean; retryLeague?: boolean; leagueSelection?: boolean }) => Promise<void | 'unavailable' | 'unconfirmed'>;
  /** Manual divine-price entry updates this session's price snapshot. */
  setDivinePriceManual: (v: number) => void;
  saveAsNewSession: (name: string) => void;
  updateCurrentSession: () => void;
  loadSession: (id: string) => void;
  deleteSession: (id: string) => void;
  renameSession: (id: string, newName: string) => void;
  newSession: () => void;
  saveScarabPreset: (name: string) => void;
  loadScarabPreset: (id: string) => void;
  deleteScarabPreset: (id: string) => void;
  saveRegexSet: (set: Omit<RegexSet, 'id'>) => void;
  deleteRegexSet: (id: string) => void;
  setRegexBuilderGroups: (groups: ModGroupState[]) => void;
  setDiscordTag: (tag: string) => void;
  setLeagueOverride: (league: string | null) => void;
  /** Explicitly repairs missing session provenance. Existing non-empty league
   *  names are immutable through this path; historical reassignment remains
   *  deliberately unsupported. */
  assignMissingSessionLeague: (league: string) => void;
  setDefaultPreset: () => void; // saves current modifier selections as persistent defaults
  clearDefaultPreset: () => void;
  clearModifierSelections: () => void;
  saveExclusionPreset: (name: string, literalRegex?: string) => void;
  updateExclusionPreset: (id: string, name: string, literalRegex?: string) => void;
  loadExclusionPreset: (id: string) => void;
  setExclusionPresetDefault: (id: string) => void;
  deleteExclusionPreset: (id: string) => void;
  setSessionNotes: (notes: string) => void;
  setInvestmentNeutralization: (v: number) => void;
  setInvestmentDismissed: (v: boolean) => void;
  dismissOnboarding: () => void;
  setLootCurrencyMode: (mode: LootCurrencyMode) => void;
  setLoadedStrategyInfo: (info: SessionState['loadedStrategyInfo']) => void;
  importSessions: (sessions: SavedSession[], conflictMode: 'skip' | 'overwrite') => void;
}

/** Closed v18 adapter data. Production repository code uses SessionState;
 * only the migration/fixture compatibility store can see this collection. */
export interface LegacySessionAdapterState {
  savedSessions: Record<string, SavedSession>;
}

export type SessionStoreState = SessionState & LegacySessionAdapterState;

/** Capture is a runtime device state, never a restart preference. Persist still
 * stores the unchanged wire object for compatibility, but hydration forcibly
 * resets the watcher before any component can ask the main process to start. */
export function mergePersistedSessionState(
  persistedState: unknown,
  currentState: SessionStoreState,
): SessionStoreState {
  const persisted = (persistedState ?? {}) as Partial<SessionStoreState>;
  return {
    ...currentState,
    ...persisted,
    manualStatistics: normalizeLocalManualStatistics(persisted.manualStatistics),
    manualRunTimer: normalizeManualRunTimer(persisted.manualRunTimer),
    overlayPreferences: normalizeOverlayPreferences(persisted.overlayPreferences),
    lootCurrencyMode: normalizeLootCurrencyMode(persisted.lootCurrencyMode),
    isWatching: false,
  };
}

export const useSessionStore = create<SessionStoreState>()(
    (set, get) => ({
      maps: [], lootItems: [], baselineItems: [], csvSources: {}, baselineTotal: 0, manualLootItems: [], manualStatistics: {},
      manualRunTimer: { ...EMPTY_MANUAL_RUN_TIMER }, manualTimerRecoveryMs: null,
      settings: { ...DEFAULT_SETTINGS, chiselRows: [] },
      authorPreferences: emptyAuthorPreferences(),
      setAuthorPreferences: (value) => set({ authorPreferences: parseAuthorPreferences(value) }),
      discordTag: DEFAULT_DISCORD_TAG, regexSets: [...DEFAULT_REGEX_SETS],
      leagueOverride: null,
      atlasBonusByLeague: {},
      retrospectiveCloseouts: {},
      pendingAtlasBonusSeed: false,
      pendingAtlasBonusValue: null,
      rareMapPresets: [],
      regexBuilderGroups: cloneDefaultGroups(),
      isWatching: false, savedSessions: {},
      activeSessionId: null, activeSessionName: null, scarabPresets: [], sessionNonce: 0,
      divinePriceFetchedAt: 0,
      sessionNotes: '', investmentNeutralization: 0, investmentDismissed: false, onboardingDismissed: false, lootCurrencyMode: 'chaos', loadedStrategyInfo: null, defaultExclusionPreset: [], defaultInclusionPreset: [], exclusionPresets: [],
      overlayPreferences: { ...DEFAULT_OVERLAY_PREFERENCES, counterIds: [...DEFAULT_OVERLAY_PREFERENCES.counterIds] },
      overlayShortcutStatus: null,
      repositoryStatus: 'dormant', repositoryError: null, repositorySessions: [], repositorySizeBytes: 0,
      currentGeneration: null, currentSessionIdentity: null, preferencesGeneration: null, layoutGeneration: null,
      saveStatus: 'idle', saveError: null, sessionLifecycle: 'live', liveSessionId: null,
      activationCheckpointNotice: null, historyStoragePressure: false,

      // parsedAt: WP9 Tier 0 — epoch ms timestamp on every parsed map (additive, no migration needed)
      addMap: (m) => set((s) => ({ maps: [...s.maps, { ...m, id: uuidv4(), parsedAt: Date.now() }] })),
      removeMap: (id) => set((s) => ({ maps: s.maps.filter((m) => m.id !== id) })),
      undoLastMap: () => set((s) => ({ maps: s.maps.slice(0, -1) })),
      clearMaps: () => {
        repositoryActions?.checkpointBeforeDestructive();
        set({ maps: [] });
      },
      clearSession: () => {
        repositoryActions?.checkpointBeforeDestructive();
        set({ maps: [], lootItems: [], baselineItems: [], csvSources: {}, baselineTotal: 0, manualLootItems: [], manualStatistics: {}, manualRunTimer: { ...EMPTY_MANUAL_RUN_TIMER }, manualTimerRecoveryMs: null });
      },
      dismissActivationCheckpointNotice: () => set({ activationCheckpointNotice: null }),
      toggleWatch: () => set((s) => (
        s.sessionLifecycle === 'live' ? { isWatching: !s.isWatching } : { isWatching: false }
      )),

      updateSetting: (key, value, origin = 'user') => {
        const apply = () => set((s) => {
          if (Object.is(s.settings[key], value)) return s;
          const atlasTreeChanged = key === 'atlasTreeUrl' && value !== s.settings.atlasTreeUrl;
          return {
            settings: {
              ...s.settings,
              ...(key === 'strategyTarget'
                ? withStrategyTarget(s.settings, value as StrategyTarget | null)
                : { [key]: value, ...(LEGACY_TARGET_KEYS.includes(key as typeof LEGACY_TARGET_KEYS[number]) ? { strategyTarget: undefined } : {}) }),
              ...(atlasTreeChanged
                ? { bestiaryAtlasSetup: undefined, mercenaryAtlasSetup: undefined }
                : {}),
            },
          };
        });
        if (origin === 'automatic') withAutomaticSessionMutation(apply);
        else apply();
      },

      setRollingPrice: (key, entry) => set(s => ({ settings: withRollingPrice(s.settings, key, entry) })),
      updateAdvSetting: (key, value) =>
        set((s) => {
          const split = (key === 'advSplitPrice' ? Number(value) : s.settings.advSplitPrice) > 0;
          if (Object.is(s.settings[key], value) && s.settings.isSplitSession === split) return s;
          const ns = { ...s.settings, [key]: value };
          const purchase = rollingQuotes.find(([quantityKey]) => quantityKey === key);
          if (purchase) {
            const priceKey = purchase[1];
            const unitPrice = ns.rollingUnitPrices?.[priceKey];
            if (unitPrice !== undefined) ns[priceKey] = rollingTotal(Number(value), unitPrice);
          }
          // Sync isSplitSession from advSplitPrice. (The old rollingCostPerMap
          // recalc side effect is gone — the session total is derived live in
          // utils/profit.ts computeRollingSessionTotal. updateAdvSetting is kept
          // as the designated setter for adv* fields.)
          ns.isSplitSession = ns.advSplitPrice > 0;
          return { settings: ns };
        }),

      updateScarab: (index, field, value) =>
        set((s) => {
          if (Object.is(s.settings.scarabs[index]?.[field], value)) return s;
          const sc = [...s.settings.scarabs];
          sc[index] = { ...sc[index], [field]: value };
          return { settings: { ...s.settings, scarabs: sc } };
        }),
      clearScarab: (index) =>
        set((s) => {
          if (s.settings.scarabs[index]?.name === '' && s.settings.scarabs[index]?.cost === 0) return s;
          const sc = [...s.settings.scarabs];
          sc[index] = { name: '', cost: 0 };
          return { settings: { ...s.settings, scarabs: sc } };
        }),

      setLootItems: (items, source) => {
        repositoryActions?.checkpointBeforeDestructive();
        // Auto-exclude gems if a gem name is configured
        const gemName = get().settings.advGemName?.trim().toLowerCase();
        const processed = gemName
          ? items.map((i) => ({ ...i, excluded: i.excluded || i.name.toLowerCase().includes(gemName) }))
          : items;
        set((s) => {
          const hadCompleteSnapshots = s.baselineItems.length > 0 && s.lootItems.length > 0;
          let manualStatistics = s.manualStatistics;
          if (processed.length > 0) {
            manualStatistics = recordRunStatisticsSetupContext(
              manualStatistics,
              'beasts',
              s.settings,
              'loot-snapshots',
              hadCompleteSnapshots,
            );
          } else if (s.baselineItems.length === 0) {
            manualStatistics = clearRunStatisticsSetupCategory(manualStatistics, 'beasts');
          }
          return {
            lootItems: processed,
            csvSources: { ...s.csvSources, current: source },
            manualStatistics,
          };
        });
      },
      setBaselineItems: (items, source) => {
        repositoryActions?.checkpointBeforeDestructive();
        set((s) => {
          const hadCompleteSnapshots = s.baselineItems.length > 0 && s.lootItems.length > 0;
          let manualStatistics = s.manualStatistics;
          if (items.length > 0) {
            manualStatistics = recordRunStatisticsSetupContext(
              manualStatistics,
              'beasts',
              s.settings,
              'loot-snapshots',
              hadCompleteSnapshots,
            );
          } else if (s.lootItems.length === 0) {
            manualStatistics = clearRunStatisticsSetupCategory(manualStatistics, 'beasts');
          }
          return {
            baselineItems: items,
            csvSources: { ...s.csvSources, baseline: source },
            baselineTotal: items.reduce((a, b) => a + b.total, 0),
            manualStatistics,
          };
        });
      },
      setCsvSources: (csvSources) => set({ csvSources }),
      setBaselineTotal: (total) => set({ baselineTotal: total }),
      toggleLootItemExcluded: (id) =>
        set((s) => ({ lootItems: s.lootItems.map((i) => i.id === id ? { ...i, excluded: !i.excluded } : i) })),
      addManualLootItem: (item) =>
        set((s) => ({ manualLootItems: [...s.manualLootItems, { ...item, id: uuidv4() }] })),
      updateManualLootItem: (id, item) =>
        set((s) => ({ manualLootItems: s.manualLootItems.map((entry) => entry.id === id ? { ...item, id } : entry) })),
      removeManualLootItem: (id) =>
        set((s) => ({ manualLootItems: s.manualLootItems.filter((entry) => entry.id !== id) })),
      clearLoot: () => {
        repositoryActions?.checkpointBeforeDestructive();
        set((s) => ({
          lootItems: [],
          csvSources: {},
          baselineItems: [],
          baselineTotal: 0,
          manualLootItems: [],
          manualStatistics: clearRunStatisticsSetupCategory(s.manualStatistics, 'beasts'),
        }));
      },
      setManualStatistic: (field, value) =>
        set((s) => {
          const previous = s.manualStatistics[field];
          const category = field === 'wildwoodEncounters' ? 'wildwood' : 'kalguuran';
          const next = setManualStatisticValue(s.manualStatistics, field, value);
          if (field !== 'wildwoodEncounters' && field !== 'starfallCraters' && field !== 'svalinnDrops') return { manualStatistics: next };
          const addsObservation = value !== null && (previous === undefined || value > previous);
          if (!categoryHasRunStatisticsObservation(next, category)) {
            return { manualStatistics: clearRunStatisticsSetupCategory(next, category) };
          }
          return {
            manualStatistics: addsObservation
              ? recordRunStatisticsSetupContext(
                next,
                category,
                s.settings,
                'manual-entry',
                categoryHasRunStatisticsObservation(s.manualStatistics, category),
              )
              : next,
          };
        }),
      setRunStatisticsInfoDismissed: (dismissed) =>
        set((s) => ({
          manualStatistics: setManualStatisticsInfoDismissedValue(s.manualStatistics, dismissed),
        })),
      setBeastStatisticsInfoDismissed: (dismissed) =>
        set((s) => ({
          manualStatistics: setBeastStatisticsInfoDismissedValue(s.manualStatistics, dismissed),
        })),
      addManualAtlasAnomalyCount: (name, amount) =>
        set((s) => {
          const next = addManualAtlasAnomalyCountValue(s.manualStatistics, name, amount);
          return {
            manualStatistics: recordRunStatisticsSetupContext(
              next,
              'anomalies',
              s.settings,
              'manual-entry',
              categoryHasRunStatisticsObservation(s.manualStatistics, 'anomalies'),
            ),
          };
        }),
      setManualAtlasAnomalyCount: (name, count) =>
        set((s) => {
          const previous = s.manualStatistics.atlasAnomalies
            ?.find((row) => row.name === name)?.count;
          const next = setManualAtlasAnomalyCountValue(s.manualStatistics, name, count);
          const addsObservation = count !== null && (previous === undefined || count > previous);
          if (!categoryHasRunStatisticsObservation(next, 'anomalies')) {
            return {
              manualStatistics: clearRunStatisticsSetupCategory(next, 'anomalies'),
            };
          }
          return {
            manualStatistics: addsObservation
              ? recordRunStatisticsSetupContext(
                next,
                'anomalies',
                s.settings,
                'manual-entry',
                categoryHasRunStatisticsObservation(s.manualStatistics, 'anomalies'),
              )
              : next,
          };
        }),
      addManualMercenaryCount: (archetype, amount) =>
        set((s) => {
          const next = addManualMercenaryCountValue(
            s.manualStatistics,
            archetype,
            amount,
          );
          return {
            manualStatistics: recordRunStatisticsSetupContext(
              next,
              'mercenaries',
              s.settings,
              'manual-entry',
              categoryHasRunStatisticsObservation(s.manualStatistics, 'mercenaries'),
            ),
          };
        }),
      setManualMercenaryCount: (archetype, count) =>
        set((s) => {
          const previous = s.manualStatistics.mercenaries
            ?.find((row) => row.archetype === archetype)?.count;
          const next = setManualMercenaryCountValue(
            s.manualStatistics,
            archetype,
            count,
          );
          const addsObservation = count !== null && (previous === undefined || count > previous);
          if (!categoryHasRunStatisticsObservation(next, 'mercenaries')) {
            return {
              manualStatistics: clearRunStatisticsSetupCategory(next, 'mercenaries'),
            };
          }
          return {
            manualStatistics: addsObservation
              ? recordRunStatisticsSetupContext(
                next,
                'mercenaries',
                s.settings,
                'manual-entry',
                categoryHasRunStatisticsObservation(s.manualStatistics, 'mercenaries'),
              )
              : next,
          };
        }),
      clearManualStatistics: () => set((s) => ({
        manualStatistics: {
          ...(s.manualStatistics.infoDismissed ? { infoDismissed: true } : {}),
          ...(s.manualStatistics.beastInfoDismissed ? { beastInfoDismissed: true } : {}),
          ...(s.manualStatistics.setupProvenance?.beasts
            ? { setupProvenance: { beasts: s.manualStatistics.setupProvenance.beasts } }
            : {}),
        },
      })),
      startManualTimer: () => set((s) => s.sessionLifecycle === 'live'
        ? { manualRunTimer: startManualRunTimerValue(s.manualRunTimer), manualTimerRecoveryMs: null }
        : {}),
      pauseManualTimer: () => set((s) => ({
        manualRunTimer: pauseManualRunTimerValue(s.manualRunTimer),
      })),
      finishManualTimer: () => set((s) => s.sessionLifecycle === 'live'
        ? { manualRunTimer: finishManualRunTimerValue(s.manualRunTimer), manualTimerRecoveryMs: null }
        : {}),
      resetManualTimer: () => set({
        manualRunTimer: { ...EMPTY_MANUAL_RUN_TIMER },
        manualTimerRecoveryMs: null,
      }),
      heartbeatManualTimer: () => set((s) => ({
        manualRunTimer: heartbeatManualRunTimerValue(s.manualRunTimer),
      })),
      setManualTimerElapsed: (milliseconds) => {
        if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) {
          throw new TypeError('Manual timer duration must be a non-negative whole number of milliseconds');
        }
        set({
          manualRunTimer: {
            accumulatedMs: milliseconds,
            runningSince: null,
            lastHeartbeatAt: null,
            finishedAt: null,
          },
          manualTimerRecoveryMs: null,
        });
      },
      resolveManualTimerRecovery: (includeGap) => set((s) => {
        const gap = s.manualTimerRecoveryMs ?? 0;
        return {
          manualRunTimer: includeGap && gap > 0
            ? { ...s.manualRunTimer, accumulatedMs: s.manualRunTimer.accumulatedMs + gap }
            : s.manualRunTimer,
          manualTimerRecoveryMs: null,
        };
      }),

      initDivinePrice: async (opts = {}): Promise<void | 'unavailable' | 'unconfirmed'> => {
        // Divine price is a session snapshot. Automatically seed only an unset
        // or legacy-default session; once authored, it stays fixed regardless
        // of age. Only an explicit price refresh requests a replacement.
        const invocation = ++divineInitSequence;
        const manualEdit = divineManualEditSequence;
        const contextEdit = divineContextEditSequence;
        const { settings: st, activeSessionId, sessionLifecycle, sessionNonce, leagueOverride } = get();
        const requestedSessionId = activeSessionId;
        const requestedLifecycle = sessionLifecycle;
        const ownsSession = (s: SessionStoreState): boolean => (
          s.activeSessionId === requestedSessionId && s.sessionLifecycle === requestedLifecycle &&
          s.sessionNonce === sessionNonce && s.leagueOverride === leagueOverride &&
          divineManualEditSequence === manualEdit &&
          divineContextEditSequence === contextEdit &&
          s.settings.divinePrice === st.divinePrice &&
          s.settings.divinePriceQuotedAt === st.divinePriceQuotedAt
        );
        // Historical-session guard (Phase 1.5): a loaded saved session is
        // never auto-mutated — the audit found this exact path repricing AND
        // re-stamping the league of old sessions, with the WP10 auto-save
        // then persisting the corruption. Guarded HERE (store level) so no
        // UI surface can forget. `repriceLoaded` = the explicit, confirmed
        // "reprice this saved session" action, the only sanctioned override.
        const loaded = sessionLifecycle === 'historical';
        if (loaded && !opts.repriceLoaded) return;
        // Resolve the league BEFORE applying price freshness. A price fetched
        // moments before a league boundary is fresh in time but stale in
        // context; skipping here used to carry the ended league's value for up
        // to 30 minutes. A context change also bypasses the one-minute retry
        // cooldown because that cooldown belongs to the previous league.
        const league = await getCurrentLeague(opts.force || opts.retryLeague || opts.leagueSelection);
        if (!ownsSession(get()) || invocation < latestApplicableDivineInit) return;
        const resolvedContext = currentLeagueSync();
        if (resolvedContext && resolvedContext !== league) return;
        if (confirmedLeagueSync() !== league) return 'unconfirmed';
        const leagueChanged = st.leagueName.trim() !== '' && st.leagueName !== league;
        const isUnset = !st.divinePriceQuotedAt && (st.divinePrice === 0 || st.divinePrice === 200);
        const needsQuote = opts.force || isUnset || (leagueChanged && !opts.leagueSelection);
        // Returning to Auto can still need to stamp the league and seed Atlas
        // even when a saved price makes the currency lookup unnecessary.
        const needsLeagueSetup = opts.leagueSelection && (
          leagueChanged || !st.leagueName || get().pendingAtlasBonusSeed || get().pendingAtlasBonusValue !== null
        );
        if (!needsQuote && !needsLeagueSetup) return;
        // A later automatic no-op must not supersede a real explicit refresh.
        latestApplicableDivineInit = invocation;
        // Price is cooldown-gated unless explicitly forced or the league
        // changed. League detection has its own in-memory cache and falls back
        // to CURRENT_LEAGUE on failure.
        // A failed refresh preserves the old price. Confirmed league/Atlas
        // seeding keeps its independent provenance guards below.
        const request = needsQuote ? requestDivinePrice(league, !!opts.force || !!opts.leagueSelection || leagueChanged) : null;
        const price = request ? await request.result : null;
        const quotedAt = new Date().toISOString();
        const applyPriceSnapshot = () => set((s) => {
          const priceOk = !!(price && price > 0);
          const stillLive = s.sessionLifecycle === 'live';
          // A cached or pending result must still own both its request and the
          // unchanged session/price context when the synchronous write occurs.
          if (!ownsSession(s) || invocation !== latestApplicableDivineInit || (request && !request.isCurrent())) return {};
          const realLeague = confirmedLeagueSync();
          // The quote belongs to the league captured before the transport, not
          // whichever league happened to become confirmed while it was pending.
          const currentLeague = currentLeagueSync();
          if ((currentLeague && currentLeague !== league) || realLeague !== league) return {};
          const sameOrUnstamped = !!realLeague && (
            !s.settings.leagueName || s.settings.leagueName === realLeague
          );
          const provenanceMismatch = stillLive && !!realLeague &&
            !!s.settings.leagueName.trim() && s.settings.leagueName !== realLeague;
          if (provenanceMismatch) {
            return { isWatching: false, sessionLifecycle: 'historical' as const };
          }
          // Automatic price/provenance mutation fails closed: fallback/unknown
          // contexts and cross-league live sessions remain untouched. Explicit
          // loaded-session repricing is separately confirmed and never stamps.
          const canAutoMutate = stillLive && sameOrUnstamped;
          const canExplicitlyReprice = !stillLive && opts.repriceLoaded === true;
          const applyPrice = priceOk && (canAutoMutate || canExplicitlyReprice);
          const stampLeague = canAutoMutate;
          // On confirmation of a live session's league (CONFIRMED only — never the
          // offline fallback, which can be stale at rollover):
          //  - if the user made a choice BEFORE confirmation, persist it to the
          //    resolved league's map (retain the choice);
          //  - else if still awaiting a seed, seed the session's Atlas Bonus from
          //    the resolved league's stored value.
          const canResolve = canAutoMutate;
          const pendingVal = s.pendingAtlasBonusValue;
          const writeChoice = canResolve && pendingVal !== null;
          const doSeed = canResolve && pendingVal === null && s.pendingAtlasBonusSeed;
          return {
            // Timestamp advances only on a successful price fetch. An unset
            // session retries initialization later, bounded by priceUtils'
            // cooldown; an already-authored price is never age-refreshed.
            ...(applyPrice ? { divinePriceFetchedAt: Date.now() } : {}),
            ...(writeChoice || doSeed ? { pendingAtlasBonusSeed: false } : {}),
            ...(writeChoice ? { pendingAtlasBonusValue: null } : {}),
            ...(writeChoice && realLeague && pendingVal !== null
              ? { atlasBonusByLeague: { ...s.atlasBonusByLeague, [realLeague]: pendingVal } }
              : {}),
            settings: {
              ...s.settings,
              ...(applyPrice && price ? { divinePrice: Math.round(price), divinePriceQuotedAt: quotedAt } : {}),
              // League is session PROVENANCE: only a live session is ever
              // stamped by a fetch. A historical view keeps its league.
              ...(stampLeague && realLeague ? { leagueName: realLeague } : {}),
              ...(doSeed && realLeague ? { atlasBonus: s.atlasBonusByLeague[realLeague] ?? false } : {}),
            },
          };
        });
        if (!opts.force && !opts.repriceLoaded) withAutomaticSessionMutation(applyPriceSnapshot);
        else applyPriceSnapshot();
        if (request?.isCurrent() && !(price && price > 0)) return 'unavailable';
        return;
      },

      setDivinePriceManual: (v) => {
        divineManualEditSequence += 1;
        closedDivineRetryNonce = get().sessionNonce;
        const { divinePrice, divinePriceQuotedAt } = get().settings;
        // Explicitly entering 200 also confirms an old, unstamped 200c default.
        if (Object.is(divinePrice, v) && (v !== 200 || divinePriceQuotedAt)) return;
        const now = Date.now();
        set((s) => ({
          divinePriceFetchedAt: now,
          settings: { ...s.settings, divinePrice: v, divinePriceQuotedAt: new Date(now).toISOString() },
        }));
      },

      saveAsNewSession: (name) => {
        if (get().repositoryStatus === 'ready' && repositoryActions) {
          void repositoryActions.nameCurrent(name);
          return;
        }
        flushActiveSessionAutoSave();
        const { maps, lootItems, baselineItems, baselineTotal, csvSources, manualLootItems, manualStatistics, manualRunTimer, settings, sessionNotes, investmentNeutralization, investmentDismissed } = get();
        const id = new Date().toISOString();
        set((s) => ({
          savedSessions: { ...s.savedSessions, [id]: { id, name, createdAt: id, maps: maps.map(stripRawText), lootItems: [...lootItems], baselineItems: [...baselineItems], baselineTotal, csvSources, manualLootItems: [...manualLootItems], manualStatistics: cloneManualStatistics(manualStatistics), manualRunTimer: normalizeManualRunTimer(manualRunTimer), settings: { ...settings }, notes: sessionNotes, investmentNeutralization, investmentDismissed } },
          activeSessionId: id, activeSessionName: name,
        }));
      },
      updateCurrentSession: () => {
        if (get().repositoryStatus === 'ready') return;
        const { maps, lootItems, baselineItems, baselineTotal, csvSources, manualLootItems, manualStatistics, manualRunTimer, settings, sessionNotes, investmentNeutralization, investmentDismissed, activeSessionId, activeSessionName, savedSessions } = get();
        if (!activeSessionId || !savedSessions[activeSessionId]) return;
        set((s) => ({
          savedSessions: { ...s.savedSessions, [activeSessionId]: { ...s.savedSessions[activeSessionId], name: activeSessionName ?? s.savedSessions[activeSessionId].name, maps: maps.map(stripRawText), lootItems: [...lootItems], baselineItems: [...baselineItems], baselineTotal, csvSources, manualLootItems: [...manualLootItems], manualStatistics: cloneManualStatistics(manualStatistics), manualRunTimer: normalizeManualRunTimer(manualRunTimer), settings: { ...settings }, notes: sessionNotes, investmentNeutralization, investmentDismissed } },
        }));
      },
      loadSession: (id) => {
        if (get().repositoryStatus === 'ready' && repositoryActions) {
          void repositoryActions.loadNamed(id);
          return;
        }
        flushActiveSessionAutoSave();
        const session = get().savedSessions[id];
        if (!session) return;
        const maps = session.maps.map((m) => {
          // Re-detect subtype flags from rawText when they weren't set at parse time
          // (sessions saved before 1.0.9 have all flags as false/undefined).
          //
          // The cast to Partial<MapData> reflects the runtime reality: localStorage
          // can contain map objects from older app versions that didn't have these
          // fields. The current MapData type requires them, so without the cast,
          // TS would mark the `false` defaults as dead code (correctly per the type,
          // but wrongly per the runtime).
          const safeM = m as Partial<MapData> & { rawText?: string };
          const raw = safeM.rawText ?? '';
          const confirmedEncounters = confirmedMapEncounters(safeM);
          const needsRedetect = !safeM.isOriginator && !safeM.isEmpoweredMirage && !safeM.isNightmare && raw.length > 0;
          return {
            isOriginator: false, isEmpoweredMirage: false,
            isNightmare: false,  isCorrupted: false,
            ...safeM,
            ...(confirmedEncounters && { confirmedEncounters }),
            ...(needsRedetect ? {
              isOriginator:     raw.includes("Originator's Memories"),
              isEmpoweredMirage: raw.includes('Empowered Mirage which covers the entire Map'),
              isNightmare:      raw.includes('Nightmare Map'),
              isCorrupted:      /\bCorrupted\b/.test(raw),
            } : {}),
          } as MapData;
        });
        // A loaded historical session keeps its OWN atlasBonus snapshot; no
        // per-league seeding applies, so clear any pending seed / held choice.
        set({ maps, lootItems: [...session.lootItems], baselineItems: [...(session.baselineItems ?? [])], csvSources: session.csvSources ?? {}, baselineTotal: session.baselineTotal ?? 0, manualLootItems: [...(session.manualLootItems ?? [])], manualStatistics: normalizeLocalManualStatistics(session.manualStatistics), manualRunTimer: normalizeManualRunTimer(session.manualRunTimer), manualTimerRecoveryMs: null, settings: { ...DEFAULT_SETTINGS, ...session.settings }, sessionNotes: session.notes ?? '', investmentNeutralization: session.investmentNeutralization ?? 0, investmentDismissed: session.investmentDismissed ?? false, activeSessionId: id, activeSessionName: session.name, isWatching: false, pendingAtlasBonusSeed: false, pendingAtlasBonusValue: null, loadedStrategyInfo: null, sessionLifecycle: 'historical', liveSessionId: null });
      },
      deleteSession: (id) =>
        get().repositoryStatus === 'ready' && repositoryActions
          ? void repositoryActions.deleteNamed(id)
          : set((s) => { const { [id]: _, ...rest } = s.savedSessions; return { savedSessions: rest, activeSessionId: s.activeSessionId === id ? null : s.activeSessionId, activeSessionName: s.activeSessionId === id ? null : s.activeSessionName }; }),
      renameSession: (id, newName) =>
        get().repositoryStatus === 'ready' && repositoryActions
          ? void repositoryActions.renameNamed(id, newName)
          : set((s) => ({ savedSessions: { ...s.savedSessions, [id]: { ...s.savedSessions[id], name: newName } }, activeSessionName: s.activeSessionId === id ? newName : s.activeSessionName })),
      newSession: () => {
        if (get().repositoryStatus === 'ready' && repositoryActions) {
          void repositoryActions.startWorking();
          return;
        }
        flushActiveSessionAutoSave();
        // Atlas Bonus is league-scoped progress (per-league, not per-session).
        // Seed the new live session from the ACTIVE league's stored value — but
        // ONLY if the league is CONFIRMED right now (confirmedLeagueSync() returns
        // override/detected, never the offline fallback; null when unknown). If
        // unknown (detection not yet resolved), start OFF and mark
        // a pending seed so initDivinePrice can seed it once the league resolves.
        // Never seed/prompt under a guessed league (that reintroduces the rollover bug).
        const known = confirmedLeagueSync();
        const seededBonus = known ? (get().atlasBonusByLeague[known] ?? false) : false;
        set((s) => ({
          maps: [],
          lootItems: [],
          csvSources: {},
          baselineItems: [],
          baselineTotal: 0,
          manualLootItems: [],
          manualStatistics: {},
          manualRunTimer: { ...EMPTY_MANUAL_RUN_TIMER },
          manualTimerRecoveryMs: null,
          sessionNotes: '',
          investmentNeutralization: 0,
          investmentDismissed: false,
          settings: {
            ...DEFAULT_SETTINGS, chiselRows: [],
            leagueName: known ?? '',
            atlasTreeUrl: newSessionAtlasUrl(known),
            atlasBonus: seededBonus,
            regexExclusions: [...s.defaultExclusionPreset],
            regexInclusions: [...s.defaultInclusionPreset],
          },
          pendingAtlasBonusSeed: known === null,
          pendingAtlasBonusValue: null,
          activeSessionId: null,
          activeSessionName: null,
          sessionLifecycle: 'live',
          liveSessionId: null,
          isWatching: false,
          loadedStrategyInfo: null,
          sessionNonce: s.sessionNonce + 1,
        }));
      },

      saveScarabPreset: (name) => {
        const p: ScarabPreset = { id: uuidv4(), name, scarabs: get().settings.scarabs.map((s) => ({ ...s })) };
        set((s) => ({ scarabPresets: [...s.scarabPresets, p] }));
      },
      loadScarabPreset: (id) => {
        const p = get().scarabPresets.find((p) => p.id === id);
        if (!p) return;
        set((s) => ({ settings: { ...s.settings, scarabs: p.scarabs.map((sc) => ({ ...sc })) } }));
      },
      deleteScarabPreset: (id) =>
        set((s) => ({ scarabPresets: s.scarabPresets.filter((p) => p.id !== id) })),
      saveRegexSet: (regexSet) => {
        const ns: RegexSet = { ...regexSet, id: uuidv4() };
        set((s) => ({ regexSets: [...s.regexSets, ns] }));
      },
      deleteRegexSet: (id) =>
        set((s) => ({ regexSets: s.regexSets.filter((r) => r.id !== id) })),
      saveRareMapPreset: (preset) => set(state => ({ rareMapPresets: [...state.rareMapPresets.filter(p => p.name !== preset.name), preset] })),
      setRegexBuilderGroups: (groups) => set({ regexBuilderGroups: groups }),
      setDiscordTag: (tag) => set((s) => s.discordTag === tag ? s : { discordTag: tag }),

      setLeagueOverride: (league) => {
        const v = normalizeLeagueOverride(league);
        if (v !== get().leagueOverride) divineContextEditSequence += 1;
        setLeagueOverrideValue(v); // clears the detection cache in league.ts
        set((s) => {
          const live = s.sessionLifecycle === 'live';
          if (!live) return { leagueOverride: v }; // never mutate a loaded historical session
          if (v) {
            const provenance = s.settings.leagueName.trim();
            if (provenance && provenance !== v) {
              // Suspend capture immediately, but do not seed any values from
              // the newly selected league into the old live payload.
              return { leagueOverride: v, isWatching: false, sessionLifecycle: 'historical' as const };
            }
            // Explicit override to a known league on a live session: re-seed its
            // Atlas Bonus from that league's stored value (supersedes any held
            // choice). Stamp only a BLANK working session: an already-recorded
            // league is provenance and an override must never rewrite it.
            return { leagueOverride: v, pendingAtlasBonusSeed: false, pendingAtlasBonusValue: null, settings: { ...s.settings, ...(s.settings.leagueName.trim() ? {} : { leagueName: v }), atlasBonus: s.atlasBonusByLeague[v] ?? false } };
          }
          // Cleared override on a live session: the active league becomes whatever
          // detection resolves — defer the re-seed to initDivinePrice.
          return { leagueOverride: v, pendingAtlasBonusSeed: true, pendingAtlasBonusValue: null };
        });
        // Resolve and fetch the selected context immediately. The provenance
        // guards above either seed a blank live session or suspend an old one
        // without restamping it.
        void get().initDivinePrice({ leagueSelection: true });
      },
      assignMissingSessionLeague: (league) => {
        const v = normalizeLeagueOverride(league);
        if (!v) return;
        set((s) => {
          // This action is a one-way repair, not a historical league editor.
          if (s.settings.leagueName.trim()) return {};
          const settings = { ...s.settings, leagueName: v };
          if (s.repositoryStatus === 'ready' || s.sessionLifecycle === 'live') return { settings };
          const legacyId = s.activeSessionId;
          if (!legacyId) return { settings };
          const saved = s.savedSessions[legacyId];
          if (!saved) return {};
          return {
            settings,
            savedSessions: {
              ...s.savedSessions,
              [legacyId]: {
                ...saved,
                settings: { ...saved.settings, leagueName: v },
              },
            },
          };
        });
      },
      setAtlasBonus: (value) =>
        set((s) => {
          const live = s.sessionLifecycle === 'live';
          const league = confirmedLeagueSync(); // confirmed active league or null (never the fallback)
          // Loaded historical session: change ONLY its own snapshot, never the map.
          if (!live) return { settings: { ...s.settings, atlasBonus: value } };
          // Live under a KNOWN league: record per-league progress immediately.
          if (league) {
            return {
              settings: { ...s.settings, atlasBonus: value },
              atlasBonusByLeague: { ...s.atlasBonusByLeague, [league]: value },
              pendingAtlasBonusSeed: false,
              pendingAtlasBonusValue: null,
            };
          }
          // Live but league NOT yet confirmed: apply to the session and HOLD the
          // choice so it's written to whichever league confirms (retained, not
          // lost). Cancels the auto-seed — the user has chosen.
          return {
            settings: { ...s.settings, atlasBonus: value },
            pendingAtlasBonusSeed: false,
            pendingAtlasBonusValue: value,
          };
        }),
      setPersonalLeagueCloseout: (leagueName, cutoffUtc) => {
        if (!isRetrospectiveLeague(leagueName)) {
          throw new Error('A supported league name is required.');
        }
        const cutoffMs = Date.parse(cutoffUtc);
        if (!Number.isFinite(cutoffMs)) {
          throw new Error('A valid retrospective cutoff is required.');
        }
        const leagueKey = normalizeLeagueKey(leagueName);
        const normalizedCutoff = new Date(cutoffMs).toISOString();
        set((s) => ({
          retrospectiveCloseouts: {
            ...s.retrospectiveCloseouts,
            [leagueKey]: {
              cutoffUtc: normalizedCutoff,
              closedAt: s.retrospectiveCloseouts[leagueKey]?.closedAt
                ?? new Date().toISOString(),
            },
          },
        }));
      },
      removePersonalLeagueCloseout: (leagueName) => {
        const leagueKey = normalizeLeagueKey(leagueName);
        set((s) => {
          const { [leagueKey]: _removed, ...remaining } = s.retrospectiveCloseouts;
          return { retrospectiveCloseouts: remaining };
        });
      },
      setDefaultPreset: () =>
        // Save current session modifier selections as the persistent default.
        set((s) => ({
          defaultExclusionPreset: [...s.settings.regexExclusions],
          defaultInclusionPreset: sanitizeBrickInclusionEntries(s.settings.regexInclusions),
        })),
      clearDefaultPreset: () => set({ defaultExclusionPreset: [], defaultInclusionPreset: [] }),
      clearModifierSelections: () => set(s => ({
        settings: { ...s.settings, regexExclusions: [], regexInclusions: [] },
      })),
      saveExclusionPreset: (name, literalRegex) => {
        const literal = literalRegex?.trim();
        const p: ExclusionPreset = {
          id: uuidv4(), name,
          terms: literal ? [] : sanitizeExclusionTerms(get().settings.regexExclusions),
          inclusions: literal ? [] : sanitizeBrickInclusionEntries(get().settings.regexInclusions),
          kind: literal ? 'literal' : 'structured',
          ...(literal ? { literalRegex: literal } : {}),
        };
        set((s) => ({ exclusionPresets: [...s.exclusionPresets, p] }));
      },
      updateExclusionPreset: (id, name, literalRegex) => {
        const literal = literalRegex?.trim();
        set((s) => ({
          exclusionPresets: s.exclusionPresets.map((preset) => preset.id !== id ? preset : {
            ...preset,
            name,
            terms: literal ? [] : sanitizeExclusionTerms(s.settings.regexExclusions),
            inclusions: literal ? [] : sanitizeBrickInclusionEntries(s.settings.regexInclusions),
            kind: literal ? 'literal' : 'structured',
            ...(literal ? { literalRegex: literal } : { literalRegex: undefined }),
          }),
        }));
      },
      loadExclusionPreset: (id) => {
        const p = get().exclusionPresets.find((p) => p.id === id);
        if (!p || p.kind === 'literal') return;
        set((s) => ({ settings: {
          ...s.settings,
          regexExclusions: [...p.terms],
          regexInclusions: sanitizeBrickInclusionEntries(p.inclusions ?? []),
        } }));
      },
      setExclusionPresetDefault: (id) => {
        const p = get().exclusionPresets.find((preset) => preset.id === id);
        if (!p || p.kind === 'literal') return;
        set({
          defaultExclusionPreset: [...p.terms],
          defaultInclusionPreset: sanitizeBrickInclusionEntries(p.inclusions ?? []),
        });
      },
      deleteExclusionPreset: (id) =>
        set((s) => ({ exclusionPresets: s.exclusionPresets.filter((p) => p.id !== id) })),
      setOverlayPreferences: (patch) => set((s) => ({
        overlayPreferences: normalizeOverlayPreferences({ ...s.overlayPreferences, ...patch }),
      })),
      setOverlayShortcutStatus: (status) => set({ overlayShortcutStatus: status }),
      setSessionNotes: (notes) => set((s) => s.sessionNotes === notes ? s : { sessionNotes: notes }),
      setInvestmentNeutralization: (v) => set({ investmentNeutralization: v }),
      setInvestmentDismissed: (v: boolean) => set({ investmentDismissed: v }),
      dismissOnboarding: () => set({ onboardingDismissed: true }),
      setLootCurrencyMode: (mode) => set({ lootCurrencyMode: normalizeLootCurrencyMode(mode) }),
      importSessions: (sessions, conflictMode) =>
        get().repositoryStatus === 'ready' && repositoryActions
          ? void repositoryActions.importNamed(sessions, conflictMode)
          : set((s) => {
          const toAdd: Record<string, SavedSession> = {};
          for (const session of sessions) {
            if (conflictMode === 'skip' && s.savedSessions[session.id]) continue;
            // Old JSON exports (pre-v16) can carry user-scoped keys in the
            // session's settings blob — scrub them so loadSession never
            // resurrects them (same scrub migrateState applies on upgrade).
            const settings: Record<string, any> = { ...(session.settings as any) };
            delete settings['discordTag'];
            delete settings['regexSets'];
            delete settings['rollingCostPerMap'];
            toAdd[session.id] = {
              ...session,
              manualStatistics: normalizeLocalManualStatistics(session.manualStatistics),
              manualRunTimer: normalizeManualRunTimer(session.manualRunTimer),
              settings: settings as SavedSession['settings'],
            };
          }
          return { savedSessions: { ...s.savedSessions, ...toAdd } };
        }),
      setLoadedStrategyInfo: (info) =>
        set((s) => ({
          loadedStrategyInfo: info,
          // Apply persistent default modifier selections when a strategy is loaded.
          settings: info
            ? {
              ...s.settings,
              regexExclusions: [...s.defaultExclusionPreset],
              regexInclusions: [...s.defaultInclusionPreset],
            }
            : s.settings,
        })),
    })
);

// Closed WP10 localStorage adapter. Phase 4's file repository installs its own
// Tier A autosave subscription and this path remains active only for migration
// fixtures/tests before repository bootstrap reaches ready.
const AUTO_SAVE_DEBOUNCE_MS = 800;
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Fire a PENDING auto-save immediately (no-op when nothing is dirty).
 * Called before session switches (loadSession/newSession/saveAsNewSession)
 * and on window close, so debounced edits are never dropped.
 */
export function flushActiveSessionAutoSave(): void {
  if (useSessionStore.getState().repositoryStatus === 'ready' && repositoryActions) {
    void repositoryActions.flush();
    return;
  }
  if (autoSaveTimer === null) return; // pending timer <=> dirty; otherwise skip the write
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  const s = useSessionStore.getState();
  if (s.activeSessionId && s.savedSessions[s.activeSessionId]) s.updateCurrentSession();
}

useSessionStore.subscribe((state, prev) => {
  if (state.repositoryStatus === 'ready') return;
  if (!state.activeSessionId) return;
  // A session switch (load / save-as-new) is not an edit: loadSession copies
  // FROM the saved session, so auto-saving here would only echo it back — and
  // in the pathological case clobber it. Never schedule on an id change.
  if (state.activeSessionId !== prev.activeSessionId) return;
  const dirty =
    state.maps !== prev.maps ||
    state.lootItems !== prev.lootItems ||
    state.baselineItems !== prev.baselineItems ||
    state.baselineTotal !== prev.baselineTotal ||
    state.manualLootItems !== prev.manualLootItems ||
    state.manualStatistics !== prev.manualStatistics ||
    state.settings !== prev.settings ||
    state.sessionNotes !== prev.sessionNotes ||
    state.investmentNeutralization !== prev.investmentNeutralization ||
    state.investmentDismissed !== prev.investmentDismissed;
  if (!dirty) return;
  if (autoSaveTimer !== null) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    const s = useSessionStore.getState();
    if (s.activeSessionId && s.savedSessions[s.activeSessionId]) s.updateCurrentSession();
  }, AUTO_SAVE_DEBOUNCE_MS);
});

// ── Selector subscription helpers (session 17: typing-lag fix) ──────────────
// Subscribing with `useSessionStore()` (no selector) re-renders the component
// on EVERY store change — a Notes keystroke used to re-render the Map Log
// table, the 600-row loot table, and every other mounted panel.
// All components must subscribe via useSessionKeys (or a custom selector for
// nested scalars, e.g. `useSessionStore((s) => s.settings.atlasTreeUrl)`).
// Convention: no bare `useSessionStore()` calls in components.

/** Pure key-pick — exported for tests. */
export function pickKeys<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = obj[k];
  return out;
}

/**
 * Subscribe to a shallow-compared slice of the session store.
 * `const { maps, settings } = useSessionKeys('maps', 'settings')` re-renders
 * only when one of the picked values changes (actions are stable references,
 * so listing them is free).
 */
export function useSessionKeys<K extends keyof SessionStoreState>(...keys: K[]): Pick<SessionStoreState, K> {
  return useSessionStore(useShallow((s) => pickKeys(s, keys)));
}

// Repository bootstrap replaces this initial value before the app mounts.
const hydratedLeagueOverride = normalizeLeagueOverride(useSessionStore.getState().leagueOverride ?? null);
if (hydratedLeagueOverride !== useSessionStore.getState().leagueOverride) {
  useSessionStore.setState({ leagueOverride: hydratedLeagueOverride });
}
setLeagueOverrideValue(hydratedLeagueOverride);

/** The app owns one automatic retry per live session, across panel mounts. */
export function scheduleLiveDivineRetry(): (() => void) | undefined {
  const { sessionNonce, leagueOverride, sessionLifecycle, settings } = useSessionStore.getState();
  if (sessionLifecycle !== 'live' || closedDivineRetryNonce === sessionNonce || settings.divinePrice || settings.divinePriceQuotedAt) {
    return;
  }
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout>;
  const eligible = (): boolean => {
    const current = useSessionStore.getState();
    return !cancelled && current.sessionNonce === sessionNonce && current.sessionLifecycle === 'live' &&
      current.leagueOverride === leagueOverride && closedDivineRetryNonce !== sessionNonce &&
      !current.settings.divinePrice && !current.settings.divinePriceQuotedAt;
  };
  const retryQuoteWhenDue = (league: string): void => {
    if (!eligible() || confirmedLeagueSync() !== league) return;
    const delay = divinePriceCooldownRemaining(league);
    if (delay > 0) {
      timer = setTimeout(() => retryQuoteWhenDue(league), delay);
      return;
    }
    closedDivineRetryNonce = sessionNonce;
    void useSessionStore.getState().initDivinePrice();
  };
  const retryWhenDue = async (): Promise<void> => {
    if (!eligible()) return;
    // A manual Refresh may still be running when the cooldown expires.
    const league = await getCurrentLeague();
    const failedAt = leagueFallbackSince();
    if (!eligible()) return;
    if (failedAt === null) {
      if (confirmedLeagueSync() === league && await useSessionStore.getState().initDivinePrice() === 'unavailable') {
        retryQuoteWhenDue(league);
      }
      return;
    }
    const delay = failedAt + DIVINE_PRICE_COOLDOWN_MS - Date.now();
    if (delay > 0) {
      timer = setTimeout(retryWhenDue, delay);
    } else {
      closedDivineRetryNonce = sessionNonce;
      await useSessionStore.getState().initDivinePrice({ retryLeague: true });
    }
  };
  void retryWhenDue();
  return () => { cancelled = true; clearTimeout(timer); };
}
import { LEGACY_TARGET_KEYS, withStrategyTarget, type StrategyTarget } from '../../../shared/strategyTarget';
