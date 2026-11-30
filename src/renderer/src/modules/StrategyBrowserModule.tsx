import {
  Card, Text, Group, Stack, Badge, TextInput, Select, MultiSelect, Button,
  ActionIcon, Loader, Alert, Tooltip, Modal, UnstyledButton, SegmentedControl, Paper,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useState, useEffect, useLayoutEffect, useSyncExternalStore, useRef } from 'react';
import { IconRefresh, IconBrandDiscord, IconShare2 } from '@tabler/icons-react';
import { useSessionKeys, useSessionStore } from '../store/useSessionStore';
import { useUIStore } from '../store/useUIStore';
import { orderedLeagueOptions, activeKnownLeagues, isLeagueEnded } from '../utils/league';
import { parseDiscordExport } from '../utils/parseDiscordExport';
import {
  Strategy, ALL_TYPE_TAGS, BROWSER_COLS, BROWSER_GRID_TEMPLATE, BROWSER_ROW_GAP, BROWSER_ROW_PAD_X,
  BROWSER_MIN_CONTENT_WIDTH, BROWSER_MAXIMIZED_COLS, BROWSER_MAXIMIZED_GRID_TEMPLATE,
  BROWSER_MAXIMIZED_MIN_CONTENT_WIDTH, BROWSER_SETUP_COLLAPSED_GRID_TEMPLATE,
  BROWSER_MAXIMIZED_SETUP_COLLAPSED_GRID_TEMPLATE, BROWSER_SETUP_COLLAPSED_MIN_CONTENT_WIDTH,
  BROWSER_MAXIMIZED_SETUP_COLLAPSED_MIN_CONTENT_WIDTH, BROWSER_ACTIVITY_WIDTH,
  BROWSER_MAXIMIZED_ACTIVITY_WIDTH,
  SortKey, SortOrder, DEFAULT_STRATEGY_SORT, SORT_DEFAULT_DIR, SORT_OPTIONS, STRATEGY_API_URL,
} from '../utils/strategyConstants';
import { StrategyCard } from '../components/StrategyCard';
import { ModuleHeader } from '../components/ui/ModuleHeader';
import { SectionLabel } from '../components/ui/SectionLabel';
import { ShareModal } from '../components/ShareModal';
import { ImportModal } from '../components/ImportModal';
import type { StrategySetupCode } from '../../../shared/strategySetupCode';
import { buildSetupOnlyImportPlan } from '../utils/setupOnlyImport';
import { discordImportSource, publishedStrategyImportSource } from '../utils/strategyImportSource';
import { PersonalRetrospectives } from '../components/PersonalRetrospectives';
import { PublicRetrospectives } from '../components/PublicRetrospectives';
import type { DiscordImport } from '../utils/parseDiscordExport';
import { COLOR, FONT } from '../utils/uiTokens'
import { WorkingSessionGuardModal } from '../components/WorkingSessionGuardModal';
import { applyAtlasStatsSyncPatch, buildAtlasStatsSyncPatch, readAtlasStatsForLeague } from '../utils/atlasStatsSync';
import { fingerprintSetupSnapshot, setupSnapshotFromDiscordImport } from '../utils/evidenceIdentity';
import { usePanelMaximized, useSetupSidebarCollapsed } from '../layout/panelLayoutContext';
import { deriveShareTags } from '../utils/shareTags';
import {
  loadNamed,
  inspectWorkingReplacement,
  nameWorking,
  startWorking,
} from '../repository/sessionRepositoryRuntime';
import { EMPTY_LIVE_BROWSER, LiveBrowserRequests, STRATEGY_PAGE_SIZE } from '../utils/strategyBrowserRequests';
import { isStrategyBackIntent } from '../utils/strategyBackNavigation';
import { applyImportedMapType } from '../utils/importBuildSettings';
import { type ImportedSetupPlan } from '../utils/investmentSetup';
import { MAP_DEVICE_SLOT_COUNT } from '../../../shared/mapDevice';
import { SafeStrategyBrowser } from '../components/SafeStrategyBrowser';
import type { SafeStrategyAction } from '../utils/safeStrategyActions';

// API base (incl. the VITE_STRATEGY_API_URL dev override) moved to
// strategyConstants.STRATEGY_API_URL — shared with the game-data loader.

// ─── Main module ───────────────────────────────────────────────────────────────
export const StrategyBrowserModule = () => {
  const [safe, setSafe] = useState<boolean | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let stop = false;
    void window.api.authorHandoff({ action: 'available' }).then(r => {
      if (!stop) { if (r.ok) setSafe(r.value); else setError(true); }
    }).catch(() => { if (!stop) setError(true); });
    return () => { stop = true; };
  }, []);
  if (error) return <Alert color="red">Could not check browsing capabilities. Reopen Strategy Browser to retry.</Alert>;
  return safe === null ? <Loader size="sm" /> : <StrategyBrowserContent safe={safe} />;
};
const StrategyBrowserContent = ({ safe }: { safe: boolean }) => {
  const isMaximized = usePanelMaximized('strategy-browser');
  const isSetupSidebarCollapsed = useSetupSidebarCollapsed();
  const browserCols = isMaximized ? BROWSER_MAXIMIZED_COLS : BROWSER_COLS;
  const browserActivityWidth = isMaximized
    ? BROWSER_MAXIMIZED_ACTIVITY_WIDTH
    : BROWSER_ACTIVITY_WIDTH;
  const browserGridTemplate = isSetupSidebarCollapsed
    ? isMaximized
      ? BROWSER_MAXIMIZED_SETUP_COLLAPSED_GRID_TEMPLATE
      : BROWSER_SETUP_COLLAPSED_GRID_TEMPLATE
    : isMaximized
      ? BROWSER_MAXIMIZED_GRID_TEMPLATE
      : BROWSER_GRID_TEMPLATE;
  const browserMinContentWidth = isSetupSidebarCollapsed
    ? isMaximized
      ? BROWSER_MAXIMIZED_SETUP_COLLAPSED_MIN_CONTENT_WIDTH
      : BROWSER_SETUP_COLLAPSED_MIN_CONTENT_WIDTH
    : isMaximized
      ? BROWSER_MAXIMIZED_MIN_CONTENT_WIDTH
      : BROWSER_MIN_CONTENT_WIDTH;
  const {
    maps, settings, discordTag, leagueOverride,
    updateSetting, updateAdvSetting, updateScarab, setLoadedStrategyInfo,
  } = useSessionKeys(
    'maps', 'settings', 'discordTag', 'leagueOverride',
    'updateSetting', 'updateAdvSetting', 'updateScarab', 'setLoadedStrategyInfo',
  );
  // Pulled up here (before handleLoadBuild uses it) via a stable-action selector.
  const requestAtlasApply = useUIStore((s) => s.requestAtlasApply);

  const apiUrl = STRATEGY_API_URL;
  const [requests] = useState(() => new LiveBrowserRequests());
  const browserState = useSyncExternalStore(requests.subscribe, requests.getSnapshot);
  const [loadedMsg,  setLoadedMsg]  = useState<string | null>(null);
  const [typeTags,   setTypeTags]   = useState<string[]>([]);
  // Default filter follows the active context: manual override wins, else the
  // newest known league/event (rollover D4). Initial value only — changing the
  // override mid-session doesn't yank an already-chosen filter.
  // Default follows the first NON-ENDED league (D5b) — a dead event stays
  // selectable in the dropdown but stops being the default.
  const [leagueFilter, setLeagueFilter] = useState<string>(leagueOverride ?? activeKnownLeagues()[0]);
  const [minDiv,     setMinDiv]     = useState('');
  const [sortBy,     setSortBy]     = useState<SortKey>(DEFAULT_STRATEGY_SORT);
  // null = server default direction for the active sort; only an explicit
  // header re-click sends ?order=. Changing the sort key always resets this.
  const [sortOrder,  setSortOrder]  = useState<SortOrder | null>(null);
  const [period,     setPeriod]     = useState('all');
  const [hideGroup,  setHideGroup]  = useState(false);
  const [browserView, setBrowserView] = useState<'live' | 'retrospectives'>('live');
  const params = new URLSearchParams({ limit: String(STRATEGY_PAGE_SIZE), offset: '0', sort: sortBy });
  if (sortOrder) params.set('order', sortOrder);
  if (typeTags.length) params.set('type_tag', typeTags.join(','));
  const divNum = parseFloat(minDiv);
  if (!isNaN(divNum) && divNum > 0) params.set('min_div', String(divNum));
  if (period !== 'all') params.set('since', period);
  if (leagueFilter) params.set('league', leagueFilter);
  const query = !safe && browserView === 'live' ? `${apiUrl}/strategies?${params}` : null;
  // Hide old-scope rows in the transition render; layout cleanup revokes all
  // old continuations before the new view becomes interactive.
  const visible = query && browserState.query === query ? browserState : EMPTY_LIVE_BROWSER;
  const { strategies, total, offset, loading, expandedId: expandedStrategyId, detailLoadingId } = visible;
  const error = visible.detailError ?? visible.listError;
  const LIMIT = STRATEGY_PAGE_SIZE;
  const strategyViewportRef = useRef<HTMLDivElement>(null);
  const strategyListScrollTopRef = useRef(0);
  const navigationAttempt = useRef(0);
  const setStrategyExpanded = (strategyId: string, expanded: boolean) => {
    const navigation = ++navigationAttempt.current;
    if (expanded) {
      strategyListScrollTopRef.current = strategyViewportRef.current?.scrollTop ?? 0;
      requests.expand(strategyId);
      requestAnimationFrame(() => {
        if (navigation !== navigationAttempt.current || requests.getSnapshot().expandedId !== strategyId) return;
        strategyViewportRef.current?.scrollTo({ top: 0 });
        strategyViewportRef.current?.focus({ preventScroll: true });
      });
    } else {
      requests.expand(null);
      requestAnimationFrame(() => {
        if (navigation !== navigationAttempt.current || requests.getSnapshot().expandedId !== null) return;
        strategyViewportRef.current?.scrollTo({ top: strategyListScrollTopRef.current });
      });
    }
  };

  const requestCurrentAtlasApply = (
    url: string,
    multiplyingModifiers?: Pick<
      DiscordImport,
      'multiplyingModifiersAllocated' | 'multiplyingModifiersFragmentCount'
    >,
  ) => {
    const targetSessionNonce = useSessionStore.getState().sessionNonce;
    requestAtlasApply(targetSessionNonce); // visible Atlas Tree lifecycle/reload
    void readAtlasStatsForLeague(url, useSessionStore.getState().settings.leagueName).then((result) => {
      if (useSessionStore.getState().sessionNonce !== targetSessionNonce) return;
      if (!result.groups) {
        setLoadedMsg(`Build loaded, but Atlas Calc could not read the Atlas Tree: ${result.error ?? 'unknown error'}.`);
        return;
      }
      const current = useSessionStore.getState();
      const patch = buildAtlasStatsSyncPatch(
        result.groups,
        url,
        current.settings.leagueName, undefined, result.allocatedNodeIds, undefined, result.choiceEffects, current.settings.atlasChoiceAnswers,
      );
      applyAtlasStatsSyncPatch(updateSetting, patch);
      // The compact authored fragment count remains stored as a compatibility
      // fallback. Populated Investment slots now win whenever they are present.
      if (multiplyingModifiers?.multiplyingModifiersAllocated === false) {
        updateSetting('fragmentCountOverride', null);
      }
    }).catch((error: unknown) => {
      if (useSessionStore.getState().sessionNonce !== targetSessionNonce) return;
      const message = error instanceof Error ? error.message : 'unknown error';
      setLoadedMsg(`Build loaded, but Atlas Calc could not read the Atlas Tree: ${message}.`);
    });
  };

  // ── Share modal ───────────────────────────────────────────────────────────────
  const [shareOpen, { open: openShare, close: closeShare }] = useDisclosure(false);
  const [shareTags, setShareTags] = useState<string[]>([]);

  const handleOpenShare = () => {
    setShareTags(deriveShareTags(settings, maps));
    openShare();
  };

  // ── Import modal ──────────────────────────────────────────────────────────────
  const [importOpen, { open: openImport, close: closeImport }] = useDisclosure(false);
  const [replacementGuardOpen, { open: openReplacementGuard, close: closeReplacementGuard }] = useDisclosure(false);
  const [replacementName, setReplacementName] = useState('');
  const [pendingReplacement, setPendingReplacement] = useState<{ run: () => Promise<void>; current: () => boolean } | null>(null);
  const [guardedWorkingMapCount, setGuardedWorkingMapCount] = useState(0);
  const [setupCommitting, setSetupCommitting] = useState(false);

  const runReplacement = (action: () => Promise<void>): void => {
    void action().catch((error: unknown) => {
      setLoadedMsg(error instanceof Error ? error.message : 'Could not switch sessions.');
    });
  };

  const requestReplacement = (action: () => Promise<void>, current: () => boolean = () => true) => {
    void inspectWorkingReplacement().then((inspection) => {
      if (!current()) return;
      if (!inspection.requiresProtection) {
        runReplacement(action);
        return;
      }
      setPendingReplacement({ run: action, current });
      setGuardedWorkingMapCount(inspection.mapCount);
      setReplacementName('');
      openReplacementGuard();
    }).catch((error: unknown) => {
      if (!current()) return;
      setLoadedMsg(error instanceof Error ? error.message : 'Could not inspect the working session.');
    });
  };

  const cancelReplacement = () => {
    setPendingReplacement(null);
    setGuardedWorkingMapCount(0);
    setReplacementName('');
    closeReplacementGuard();
  };

  const continueReplacement = async (saveFirst: boolean): Promise<void> => {
    const action = pendingReplacement;
    if (!action) return;
    if (!action.current()) { cancelReplacement(); return; }
    try {
      if (saveFirst) {
        const name = replacementName.trim();
        if (!name) return;
        await nameWorking(name);
      }
      cancelReplacement();
      if (action.current()) await action.run();
    } catch (error: unknown) {
      setLoadedMsg(error instanceof Error ? error.message : 'Could not switch sessions.');
    }
  };

  const applyReusableSetup = (plan: ImportedSetupPlan): void => {
    applyImportedMapType(plan.mapType, (mapType) => updateSetting('mapType', mapType));
    updateSetting('threadSlots', []);
    updateSetting('ember', undefined);
    updateSetting('chiselType', plan.chiselType);
    updateSetting('chiselUsed', plan.chiselType.length > 0);
    updateSetting('chiselPrice', 0);
    for (let index = 0; index < MAP_DEVICE_SLOT_COUNT; index += 1) {
      updateScarab(index, 'name', plan.scarabNames[index] ?? '');
      updateScarab(index, 'cost', 0);
    }
    updateAdvSetting('advDeliOrbType', plan.deliriumType);
    updateAdvSetting('deliriumOrbSpend', plan.deliriumOrbTypes?.map(type => ({ type, count: 0, priceEach: null })));
    updateAdvSetting('advDeliOrbQtyPerMap', plan.deliriumCountPerMap);
    updateAdvSetting('advDeliOrbPriceEach', 0);
    updateAdvSetting('advAstrolabeType', plan.astrolabeType);
    updateAdvSetting('advAstrolabePrice', 0);
    updateAdvSetting('advAstrolabeCount', 0);
  };

  // ── Load build (called by both StrategyCard and ImportModal) ─────────────────
  const applySetupSource = async (setup: StrategySetupCode, action?: SafeStrategyAction, continuationLeague?: string): Promise<void> => {
    const plan = buildSetupOnlyImportPlan(setup);
    action?.assertCurrent();
    if (action) setSetupCommitting(true);
    try {
      await startWorking(true, action, continuationLeague);
      action?.assertCurrent();
      updateSetting('strategyTarget', null);
      updateSetting('strategySourceParty', setup.party ?? null);
      applyReusableSetup(plan.investment);
      if (plan.device && setup.league === useSessionStore.getState().settings.leagueName) {
        updateSetting('threadSlots', plan.device.threadSlots);
        updateSetting('ember', plan.device.ember);
        updateSetting('mapEnchants', plan.device.mapEnchants);
        if (plan.atlasTreeUrl) updateSetting('atlasChoiceAnswers', {
          sourceUrl: plan.atlasTreeUrl, leagueName: setup.league, effects: plan.device.choices,
        });
      }
      const modifiers = plan.multiplyingModifiers;
      if (modifiers.allocated !== null) {
        updateSetting('multiplyingModifiersAllocated', modifiers.allocated);
        updateSetting('fragmentCountOverride', modifiers.allocated ? modifiers.fragmentCount : null);
      }
      setLoadedStrategyInfo(plan.source);
      if (plan.atlasTreeUrl) {
        updateSetting('atlasTreeUrl', plan.atlasTreeUrl);
        requestCurrentAtlasApply(plan.atlasTreeUrl, {
          multiplyingModifiersAllocated: modifiers.allocated,
          multiplyingModifiersFragmentCount: modifiers.fragmentCount,
        });
      }
      setLoadedMsg('Setup applied. Add current prices in Investment.');
      setTimeout(() => setLoadedMsg(null), 6000);
    } finally {
      if (action) setSetupCommitting(false);
    }
  };

  const applyStrategyBuild = (strategy: Strategy): Promise<void> =>
    applySetupSource(publishedStrategyImportSource(strategy));

  const handleLoadBuild = (strategy: Strategy) => {
    requestReplacement(() => applyStrategyBuild(strategy));
  };

  const handleLoadPersonalSession = (sessionId: string) => {
    // Viewing a named session preserves the distinct live working target, so
    // this path does not invoke the replacement guard.
    runReplacement(() => loadNamed(sessionId));
  };

  // ── Continue strategy (replacement or evidence, fresh or current) ──────────
  // The card action deliberately funnels both author workflows through one
  // choice. A fresh source clones setup into an empty session; a current source
  // leaves maps, loot and authored prices untouched and only arms the target.
  const [continueCandidate, setContinueCandidate] = useState<Strategy | null>(null);
  const [continueOperation, setContinueOperation] = useState<'evidence' | 'replace'>('evidence');
  const [continueSource, setContinueSource] = useState<'fresh' | 'current'>('fresh');
  const [continueStarting, setContinueStarting] = useState(false);
  const [continueError, setContinueError] = useState<string | null>(null);

  const openContinueCandidate = (s: Strategy) => {
    setContinueOperation('evidence');
    setContinueSource(maps.length > 0 ? 'current' : 'fresh');
    setContinueError(null);
    setContinueCandidate(s);
  };

  const armReplacementTarget = (candidate: Strategy, cloneSetup: boolean) => {
    const apply = async () => {
      if (cloneSetup) await applyStrategyBuild(candidate);
      updateSetting('evidenceTargetStrategyId', null);
      updateSetting('evidenceTargetStrategyName', null);
      updateSetting('evidenceTargetExpectedRevision', null);
      updateSetting('evidenceTargetSetupFingerprint', null);
      updateSetting('updateTargetStrategyId', candidate.id);
      updateSetting('updateTargetStrategyName', candidate.strategy_name || candidate.discord_username || null);
      setLoadedMsg(`Replacement run armed for "${candidate.strategy_name || 'your strategy'}" using ${cloneSetup ? 'a fresh cloned setup' : 'the current session'}. Sharing it will replace the published strategy while preserving votes.`);
    };
    setContinueCandidate(null);
    if (cloneSetup) requestReplacement(apply);
    else apply();
  };

  const armEvidenceTarget = async (candidate: Strategy, cloneSetup: boolean) => {
    setContinueStarting(true);
    setContinueError(null);
    try {
      const response = await fetch(`${apiUrl}/strategies/${candidate.id}`);
      if (!response.ok) throw new Error(`Strategy server returned ${response.status}`);
      const current = await response.json() as Strategy;
      const parsed = current.raw_export ? parseDiscordExport(current.raw_export) : null;
      if (!parsed || parsed.operationError) {
        throw new Error('The current strategy export cannot be verified. Refresh the card or report it before adding evidence.');
      }
      const targetLeague = parsed.league || current.league || '';
      if (!targetLeague) throw new Error('The strategy has no authoring league, so compatibility cannot be proved.');
      if (isLeagueEnded(targetLeague)) {
        throw new Error(`Evidence is closed for ended league ${targetLeague}.`);
      }
      const revision = current.current_revision;
      if (!Number.isInteger(revision) || revision! < 1) {
        throw new Error('The strategy revision is unavailable. Refresh and try again.');
      }
      const setupFingerprint = await fingerprintSetupSnapshot(
        setupSnapshotFromDiscordImport(parsed),
      );

      const apply = async () => {
        if (cloneSetup) {
          await applyStrategyBuild(current);
          updateSetting('leagueName', targetLeague);
        }
        updateSetting('updateTargetStrategyId', null);
        updateSetting('updateTargetStrategyName', null);
        updateSetting('evidenceTargetStrategyId', current.id);
        updateSetting('evidenceTargetStrategyName', current.strategy_name || current.discord_username || null);
        updateSetting('evidenceTargetExpectedRevision', revision!);
        updateSetting('evidenceTargetSetupFingerprint', setupFingerprint);
        setLoadedMsg(`Evidence run armed for "${current.strategy_name || 'your strategy'}" using ${cloneSetup ? 'a fresh cloned setup' : 'the current session'}. Authored prices may differ between runs; setup compatibility is rechecked when sharing.`);
      };
      setContinueCandidate(null);
      if (cloneSetup) requestReplacement(apply);
      else await apply();
    } catch (error: unknown) {
      setContinueError(error instanceof Error ? error.message : 'Could not continue the strategy.');
    } finally {
      setContinueStarting(false);
    }
  };

  const confirmContinueStrategy = (candidate: Strategy) => {
    const cloneSetup = continueSource === 'fresh';
    if (continueOperation === 'replace') armReplacementTarget(candidate, cloneSetup);
    else void armEvidenceTarget(candidate, cloneSetup);
  };

  const handleLoadFromImport = (parsed: DiscordImport) => {
    if (parsed.operationError) return;
    requestReplacement(() => applySetupSource(discordImportSource(parsed)));
  };

  const handleLoadSetupCode = (setup: StrategySetupCode) => {
    requestReplacement(() => applySetupSource(setup));
  };

  // ── Sorting (dropdown + click-header share the same state) ──────────────────
  const setSort = (key: SortKey) => { setSortBy(key); setSortOrder(null); };
  const effectiveDir: SortOrder = sortOrder ?? SORT_DEFAULT_DIR[sortBy];
  const handleHeaderSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortOrder(effectiveDir === 'asc' ? 'desc' : 'asc'); // re-click flips
    } else {
      setSort(key);
    }
  };
  const sortArrow = (key: SortKey) =>
    sortBy === key ? (effectiveDir === 'asc' ? ' ▲' : ' ▼') : '';

  const { pendingStrategyAction, clearStrategyAction } = useUIStore();

  useEffect(() => {
    if (!pendingStrategyAction) return;
    if (pendingStrategyAction === 'share')  handleOpenShare();
    if (pendingStrategyAction === 'import') openImport();
    clearStrategyAction();
  }, [pendingStrategyAction]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (query) requests.activate(query);
    else requests.deactivate();
    return () => {
      navigationAttempt.current += 1;
      requests.deactivate();
    };
  }, [requests, query]);

  const hasMore = offset + LIMIT < total;

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <>
      <ShareModal opened={shareOpen} onClose={closeShare} initialTags={shareTags} />
      <ImportModal opened={importOpen} onClose={closeImport} onLoadBuild={handleLoadFromImport} onLoadSetup={handleLoadSetupCode} />
      <WorkingSessionGuardModal
        opened={replacementGuardOpen}
        mapCount={guardedWorkingMapCount}
        name={replacementName}
        actionDescription="Loading these build settings"
        onNameChange={setReplacementName}
        onSave={() => continueReplacement(true)}
        onDiscard={() => continueReplacement(false)}
        onCancel={cancelReplacement}
      />
      <Modal opened={setupCommitting} onClose={() => undefined} title="Loading setup"
        withCloseButton={false} closeOnEscape={false} closeOnClickOutside={false}>
        <Text size="sm">Saving the session change…</Text>
      </Modal>

      <Modal opened={continueCandidate !== null}
        onClose={() => { if (!continueStarting) setContinueCandidate(null); }}
        title={`Continue "${continueCandidate?.strategy_name || 'your strategy'}"`} size="sm">
        <Stack gap="sm">
          <Text size="xs" fw={600}>What should the next share do?</Text>
          <SegmentedControl
            fullWidth size="xs" value={continueOperation}
            onChange={(value) => setContinueOperation(value as 'evidence' | 'replace')}
            data={[
              { value: 'evidence', label: 'Add another run' },
              { value: 'replace', label: 'Replace strategy' },
            ]}
          />
          <Alert color={continueOperation === 'evidence' ? 'teal' : 'indigo'} variant="light" p="xs">
            <Text size="xs">
              {continueOperation === 'evidence'
                ? 'Adds this run to the existing evidence pool without replacing the published strategy. Different authored prices are preserved per run and are not compatibility gates.'
                : 'Publishes this run as a new revision of the strategy. The previous evidence pool is replaced; votes and the original post date are preserved.'}
            </Text>
          </Alert>
          <Text size="xs" fw={600}>Where should the run start?</Text>
          <SegmentedControl
            fullWidth size="xs" value={continueSource}
            onChange={(value) => setContinueSource(value as 'fresh' | 'current')}
            data={[
              { value: 'fresh', label: 'Start fresh session' },
              { value: 'current', label: `Use current session (${maps.length} maps)` },
            ]}
          />
          <Text size="xs" c="dimmed">
            {continueSource === 'fresh'
              ? 'Loads the available published setup into an empty session. Enter prices for the new run.'
              : 'Keeps the current maps, loot, settings and authored prices. Compatibility is checked before sharing, so an unrelated setup is blocked rather than mixed into the pool.'}
          </Text>
          {continueOperation === 'evidence' && (continueCandidate?.evidence_run_count ?? 0) > 0 && (
            <Text size="xs" c="teal">
              Current pool: {continueCandidate!.evidence_run_count} runs / {continueCandidate!.evidence_map_count ?? continueCandidate!.map_count ?? 0} maps
            </Text>
          )}
          {continueError && (
            <Alert color="red" variant="light" p="xs"><Text size="xs">{continueError}</Text></Alert>
          )}
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" disabled={continueStarting}
              onClick={() => setContinueCandidate(null)}>Cancel</Button>
            <Button size="xs" color={continueOperation === 'evidence' ? 'teal' : 'indigo'} loading={continueStarting}
              onClick={() => continueCandidate && confirmContinueStrategy(continueCandidate)}>
              Continue strategy
            </Button>
          </Group>
        </Stack>
      </Modal>

      {safe ? <SafeStrategyBrowser onShare={handleOpenShare} onImport={openImport}
        applySetup={applySetupSource} runAction={(action, fresh, current) => fresh ? requestReplacement(action, current) : runReplacement(action)}
        onLoadPersonal={handleLoadPersonalSession} message={loadedMsg} /> : <div style={{ height: '100%', overflowX: 'auto', overflowY: 'hidden' }}>
      <Card shadow="sm" padding="sm" radius="md" withBorder h="100%" style={{ display: 'flex', flexDirection: 'column', minWidth: browserMinContentWidth }}>
        {/* session-16: "Strategy Browser" title dropped (redundant with the
            tab label); the count badge anchors the left. */}
        <div style={{ flexShrink: 0, padding: '2px 2px 10px' }}>
        <ModuleHeader
          title={
            <Group gap="xs" wrap="nowrap">
              <SegmentedControl
                size="xs"
                value={browserView}
                onChange={(value) => setBrowserView(value as 'live' | 'retrospectives')}
                data={[
                  { value: 'live', label: 'Live' },
                  { value: 'retrospectives', label: 'Retrospectives' },
                ]}
              />
              {browserView === 'live' && (
                <Tooltip label="Strategies matching the current filters" withArrow>
                  <Badge color="gray" variant="outline" size="sm" style={{ cursor: 'default', fontVariantNumeric: 'tabular-nums' }}>{total} strategies</Badge>
                </Tooltip>
              )}
            </Group>
          }
          right={
            browserView === 'live' ? <Group gap="xs">
              <Tooltip label="Analyse an export from Discord">
                <Button size="xs" variant="default" leftSection={<IconBrandDiscord size={12} />} onClick={openImport}>Import Strategy</Button>
              </Tooltip>
              <Tooltip label="Share your current session">
                <Button size="xs" variant="default" leftSection={<IconShare2 size={12} />} onClick={handleOpenShare}>Share Strategy</Button>
              </Tooltip>
              <Tooltip label="Refresh strategies" withArrow>
                <ActionIcon size="md" variant="default" loading={loading} aria-label="Refresh strategies"
                  onClick={() => void requests.refresh()}><IconRefresh size={14} /></ActionIcon>
              </Tooltip>
            </Group> : undefined
          }
        />
        </div>

        {browserView === 'live' ? (
          <>
        <Paper withBorder radius="md" p="sm" mb="sm" style={{ flexShrink: 0 }}>
          <Group gap="md" wrap="nowrap" align="flex-end">
            <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
              <SectionLabel>Filters</SectionLabel>
              <Group gap="xs" wrap="nowrap">
                <MultiSelect size="xs" placeholder="Any type" clearable style={{ flex: 1 }}
                  data={ALL_TYPE_TAGS.map((t) => ({ value: t, label: t.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') }))}
                  value={typeTags} onChange={setTypeTags} maxDropdownHeight={200} searchable />
                <Select size="xs" style={{ width: 110 }}
                  data={orderedLeagueOptions([leagueOverride, leagueFilter]).map((l) => ({ value: l, label: l }))}
                  value={leagueFilter} onChange={(v) => setLeagueFilter(v ?? leagueOverride ?? activeKnownLeagues()[0])} />
                <TextInput size="xs" placeholder="Min d/map" style={{ width: 80 }}
                  value={minDiv} onChange={(e) => setMinDiv(e.currentTarget.value)} />
                <Select size="xs" style={{ width: 90 }}
                  data={[{ value: 'all', label: 'All time' },{ value: '1d', label: 'Last 24h' },{ value: '3d', label: 'Last 3 days' },{ value: '7d', label: 'Last 7 days' }]}
                  value={period} onChange={(v) => setPeriod(v ?? 'all')} />
              </Group>
            </Stack>
            <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
              <SectionLabel>Sort and visibility</SectionLabel>
              <Group gap="xs" wrap="nowrap">
                <Select size="xs" style={{ flex: 1 }}
                  data={SORT_OPTIONS}
                  value={sortBy} onChange={(v) => setSort((v as SortKey) ?? DEFAULT_STRATEGY_SORT)} />
                <Tooltip label={hideGroup ? 'Group/party strategies hidden — click to show them' : 'Click to hide group/party strategies'} withArrow>
                  <Button size="xs" variant={hideGroup ? 'light' : 'default'} color={hideGroup ? 'cyan' : undefined}
                    onClick={() => setHideGroup((v) => !v)}>
                    {hideGroup ? 'Show group' : 'Hide group'}
                  </Button>
                </Tooltip>
              </Group>
            </Stack>
          </Group>
        </Paper>

        <div
          ref={strategyViewportRef}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (!expandedStrategyId) return;
            const target = event.target as HTMLElement | null;
            const targetEditable = !!target?.closest('input, textarea, select, [contenteditable="true"]');
            if (!isStrategyBackIntent({
              kind: 'keyboard',
              key: event.key,
              altKey: event.altKey,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              targetEditable,
              defaultPrevented: event.defaultPrevented,
            })) return;
            event.preventDefault();
            event.stopPropagation();
            setStrategyExpanded(expandedStrategyId, false);
          }}
          onMouseUp={(event) => {
            if (!expandedStrategyId || !isStrategyBackIntent({
              kind: 'mouse',
              button: event.button,
              defaultPrevented: event.defaultPrevented,
            })) return;
            event.preventDefault();
            event.stopPropagation();
            setStrategyExpanded(expandedStrategyId, false);
          }}
          style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 6px 6px', border: `1px solid ${COLOR.border}`, borderRadius: 6, position: 'relative', isolation: 'isolate', outline: 'none' }}>
        {!expandedStrategyId && <div style={{
          display: 'grid', gridTemplateColumns: browserGridTemplate,
          columnGap: BROWSER_ROW_GAP, alignItems: 'center', marginBottom: 3,
          padding: `2px ${BROWSER_ROW_PAD_X}px`, position: 'sticky', top: 0,
          zIndex: 10, background: COLOR.surfaceSectionContent,
          borderBottom: `1px solid ${COLOR.border}`, boxShadow: `0 2px 0 ${COLOR.bgDeep}`,
        }}>
          <div style={{ width: browserCols.chevron, flexShrink: 0 }} />
          <Text size="xs" c="dimmed" style={{ width: browserCols.author, flexShrink: 0, fontSize: FONT.small }}>Strategy</Text>
          <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 0, fontSize: FONT.small }}>Tags</Text>
          {isSetupSidebarCollapsed && (
            <Tooltip label="Time since the latest published result, or its latest update when revised — click to sort. Exact dates remain inside the expanded card." withArrow multiline w={270}>
              <UnstyledButton onClick={() => handleHeaderSort('activity')} aria-pressed={sortBy === 'activity'}
                style={{ width: browserActivityWidth, flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>
                Published / updated{sortArrow('activity')}
              </UnstyledButton>
            </Tooltip>
          )}
          <Tooltip label="Observed average when exact map evidence was shared; otherwise the 6-mod/8-mod strategy bucket. Filtering always uses the bucket." withArrow multiline w={250}>
            <Text size="xs" c="dimmed" style={{ width: browserCols.mod, textAlign: 'center', flexShrink: 0, fontSize: FONT.small, cursor: 'help' }}>Mod</Text>
          </Tooltip>
          <Tooltip label="Total maps represented by the visible result pool — click to sort" withArrow multiline w={250}>
            <UnstyledButton onClick={() => handleHeaderSort('map_count')} aria-pressed={sortBy === 'map_count'}
              style={{ width: browserCols.maps, textAlign: 'center', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>
              Maps{sortArrow('map_count')}
            </UnstyledButton>
          </Tooltip>
          <Tooltip label="All-in: total investment ÷ map count — click to sort" withArrow>
            <UnstyledButton onClick={() => handleHeaderSort('cost_per_map')} aria-pressed={sortBy === 'cost_per_map'}
              style={{ width: browserCols.cost, textAlign: 'center', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>Cost/map{sortArrow('cost_per_map')}</UnstyledButton>
          </Tooltip>
          <Tooltip label="Click to sort by total investment" withArrow>
            <UnstyledButton onClick={() => handleHeaderSort('least_invest')} aria-pressed={sortBy === 'least_invest'}
              style={{ width: browserCols.invest, textAlign: 'center', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>Total Invest{sortArrow('least_invest')}</UnstyledButton>
          </Tooltip>
          <Tooltip label="Click to sort by net profit" withArrow>
            <UnstyledButton onClick={() => handleHeaderSort('net_profit')} aria-pressed={sortBy === 'net_profit'}
              style={{ width: browserCols.profit, textAlign: 'center', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>Total Profit{sortArrow('net_profit')}</UnstyledButton>
          </Tooltip>
          <Tooltip label="Community score from thumbs reactions on the Discord post — click to sort" withArrow>
            <UnstyledButton onClick={() => handleHeaderSort('score')} aria-pressed={sortBy === 'score'}
              style={{ width: browserCols.score, textAlign: 'center', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>Score{sortArrow('score')}</UnstyledButton>
          </Tooltip>
          <Tooltip label="Optional author-reported context — click to select it as the sort. It is never the default ranking; div/map stays primary. Strategies without shared time list last." withArrow multiline w={270}>
            <UnstyledButton onClick={() => handleHeaderSort('div_per_hour')} aria-pressed={sortBy === 'div_per_hour'}
              style={{ width: browserCols.dph, textAlign: 'right', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>div/h{sortArrow('div_per_hour')}</UnstyledButton>
          </Tooltip>
          <Tooltip label="Click to sort by divines per map" withArrow>
            <UnstyledButton onClick={() => handleHeaderSort('div_per_map')} aria-pressed={sortBy === 'div_per_map'}
              style={{ width: browserCols.dpm, textAlign: 'right', flexShrink: 0, fontSize: FONT.small, color: COLOR.textFaint, cursor: 'pointer', userSelect: 'none' }}>Profit/map{sortArrow('div_per_map')}</UnstyledButton>
          </Tooltip>
        </div>}

        {loadedMsg && <Alert color="teal" variant="light" p="xs" mb={6} style={{ flexShrink: 0 }}><Text size="xs">{loadedMsg}</Text></Alert>}
        {error     && <Alert color="red"  variant="light" p="xs" mb={6} style={{ flexShrink: 0 }}><Text size="xs">{error}</Text></Alert>}

          {!loading && strategies.length === 0 && !error && (
            <Stack align="center" justify="center" style={{ height: 120 }} gap="xs">
              <Text size="sm" c="dimmed">No strategies yet.</Text>
              <Text size="xs" c="dimmed">Use the Share button to post your first session.</Text>
            </Stack>
          )}
          <Stack gap={expandedStrategyId ? 0 : 'xs'}>
            {strategies
              .filter((s) => {
                if (expandedStrategyId) return s.id === expandedStrategyId;
                if (!hideGroup) return true;
                const grp = s.is_group_play || (s.raw_export ? /Party Play:\s*Yes/i.test(s.raw_export) : false);
                return !grp;
              })
              .map((s) => <StrategyCard key={s.id} strategy={s} onLoadBuild={handleLoadBuild}
                onContinueStrategy={openContinueCandidate}
                discordTag={discordTag} maximized={isMaximized}
                showPublishedActivity={isSetupSidebarCollapsed}
                detailLoading={detailLoadingId === s.id}
                expanded={expandedStrategyId === s.id}
                onExpandedChange={(expanded) => setStrategyExpanded(s.id, expanded)} />)}
          </Stack>
          {!expandedStrategyId && hasMore && !loading && (
            <Button variant="subtle" size="xs" fullWidth mt={8} onClick={() => void requests.loadMore()}>
              Load more ({total - offset - LIMIT} remaining)
            </Button>
          )}
          {!expandedStrategyId && loading && <Group justify="center" mt={12}><Loader size="sm" /></Group>}
        </div>

        <Text size="xs" c="dimmed" ta="center" mt={6} style={{ flexShrink: 0 }}>
          Vote with the thumbs reactions in Discord · Share submits your session · Load Build starts a new session
        </Text>
          </>
        ) : (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            <Stack gap="md">
              <PersonalRetrospectives onLoadSession={handleLoadPersonalSession} />
              <PublicRetrospectives onLoadStrategy={handleLoadBuild} />
            </Stack>
          </div>
        )}
      </Card>
      </div>}
    </>
  );
};
