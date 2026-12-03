import { atlasChoiceRows } from '../utils/atlasShareReview';
import { deviceInvestment } from '../utils/profit';
import { atlasVersionOf } from '../utils/strategyCompat';
import { getAtlasCompletionBonus, getManifest } from '../utils/gameData';
import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Group,
  Stack,
  Switch,
  Text,
  Tooltip,
} from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { IconRefresh, IconTree, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useSessionKeys, useSessionStore } from '../store/useSessionStore';
import { useUIStore } from '../store/useUIStore';
import { computeMultiplier } from '../utils/profit';
import { inferMapType } from '../utils/mapTypeDetection';
import { confirmedLeagueSync, mapDisplayLeague } from '../utils/league';
import { FONT } from '../utils/uiTokens';
import { isPathofpathingTreeUrl } from '../utils/atlasUrl';
import {
  atlasCalcChoiceLabel,
  atlasSyncPresentation,
  atlasSyncState,
  describeMapModifierSource,
  fragmentSourceLabel,
  shouldShowAtlasSyncGuidance,
} from '../utils/atlasCalcPresentation';
import { atlasSyncProblem, applyAtlasStatsSyncPatch, buildAtlasStatsSyncPatch, readAtlasStatsForLeague } from '../utils/atlasStatsSync';
import { MULTIPLYING_EFFECT_PER_FRAGMENT } from '../../../shared/mapDevice';
import { AtlasCalcSectionBar } from '../components/AtlasCalcSectionBar';
import './AtlasCalcModule.css';
import { SurpassingChanceSection } from '../components/SurpassingChanceSection';

const SourceRow = ({ name, value, source, detail, active = false }: {
  name: string;
  value: string;
  source: string;
  detail: string;
  active?: boolean;
}) => (
  <Tooltip label={detail} events={{ hover: true, focus: true, touch: true }} multiline w={300} withArrow openDelay={350}>
    <div className="atlas-calc-source-row" tabIndex={0}>
      <div className="atlas-calc-source-copy">
        <Text size="xs" fw={600}>{name}</Text>
        {source && <Text size="xs" c="dimmed" className="atlas-calc-source-label">{source}</Text>}
      </div>
      <Text size="xs" fw={700} className={active ? 'atlas-calc-source-value is-active' : 'atlas-calc-source-value'}>
        {value}
      </Text>
    </div>
  </Tooltip>
);

const fmt1 = (value: number): string => Number.isInteger(value) ? String(value) : value.toFixed(1);

export const AtlasCalcModule = ({ embedded = false }: { embedded?: boolean } = {}) => {
  const { ref: panelRef, width: panelWidth } = useElementSize();
  const compactPanel = panelWidth > 0 && panelWidth < 280;
  const {
    maps,
    settings,
    updateSetting,
    setAtlasBonus,
    atlasBonusByLeague,
    sessionNonce,
    sessionLifecycle,
  } = useSessionKeys(
    'maps',
    'settings',
    'updateSetting',
    'setAtlasBonus',
    'atlasBonusByLeague',
    'sessionNonce',
    'sessionLifecycle',
  );
  const requestPanel = useUIStore((state) => state.requestPanel);
  const [treeOpen, setTreeOpen] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [legacyNoticeDismissed, setLegacyNoticeDismissed] = useState(false);
  const [autoDetectMsg, setAutoDetectMsg] = useState<string | null>(null);

  useEffect(() => {
    setBreakdownOpen(false);
    setTreeOpen(false);
    setRefreshing(false);
    setSyncError(null);
    setLegacyNoticeDismissed(false);
  }, [sessionNonce]);

  useEffect(() => {
    setSyncError(null);
    setLegacyNoticeDismissed(false);
  }, [settings.atlasTreeUrl]);

  // The compatibility map type remains persisted/wire-visible, but ordinary
  // sessions no longer edit it here. Map Log evidence updates the fallback.
  useEffect(() => {
    if (maps.length === 0) return undefined;
    const inferred = inferMapType(maps, settings.mapType);
    if (inferred !== settings.mapType) {
      updateSetting('mapType', inferred, 'automatic');
      setAutoDetectMsg(`Fallback updated to ${inferred} from ${maps.length} maps`);
      const timer = setTimeout(() => setAutoDetectMsg(null), 4000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [maps.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const multiplierResult = computeMultiplier(settings, maps);
  const {
    multiplier,
    fragmentCount,
    fragmentCountSource,
    fragmentEffect,
    nodeEffect,
    scarabOfRiskMods,
    effectiveMods,
    mountBonus,
  } = multiplierResult;

  const mapSource = describeMapModifierSource(maps, settings.mapType);
  const syncState = atlasSyncState(settings, sessionLifecycle);
  const choiceNodes = syncState === 'current' ? atlasChoiceRows(settings) : [];
  const conflicts = choiceNodes.flatMap(row => row.conflictHint ? [row.conflictHint] : []);
  const syncStatus = conflicts.length
    ? { color: 'orange', label: 'Choices differ', detail: conflicts.join('\n\n') + '\n\nThis session uses the saved choice. Sync to use the tree selection.' }
    : choiceNodes.some(row => row.missing)
    ? { color: 'orange', label: 'Choice missing', detail: 'An allocated Atlas node has no recorded selection.' }
    : atlasSyncPresentation(syncState);
  const hasTree = isPathofpathingTreeUrl(settings.atlasTreeUrl);
  const riskScarabs = scarabOfRiskMods / 2;
  const atlasSource = syncState === 'current'
    ? 'Atlas Tree · current sync'
    : syncState === 'other-league-read' ? 'Atlas Tree · last sync for another league'
    : syncState === 'changed-since-read'
      ? 'Atlas Tree · last sync is stale'
      : syncState === 'previous-league'
        ? 'Atlas Tree · previous league'
        : syncState === 'legacy-imported'
          ? 'Legacy/imported setup'
          : 'Atlas Tree · not synced';
  const readAt = settings.atlasStatsRead?.readAt;
  const readDetail = readAt && Number.isFinite(Date.parse(readAt))
    ? ` Last successful read: ${new Date(readAt).toLocaleString()}.`
    : '';
  const activeLeague = confirmedLeagueSync();
  const showBonusHint = sessionLifecycle === 'live'
    && !!activeLeague
    && !settings.atlasBonus
    && atlasBonusByLeague[activeLeague] === undefined;
  const showGuidance = shouldShowAtlasSyncGuidance(syncState, {
    syncUnavailable: syncError !== null,
    legacyNoticeDismissed,
  });
  const guidance = syncError
    ? {
        title: 'Atlas sync unavailable',
        detail: `The Atlas Tree could not be read: ${syncError}`,
      }
    : syncState === 'other-league-read' || syncState === 'changed-since-read'
      ? atlasSyncProblem(settings)!
      : syncState === 'previous-league'
          ? {
              title: 'Previous league setup',
              detail: 'This session belongs to a previous league. Its saved Atlas inputs remain visible for reference.',
            }
          : syncState === 'legacy-imported'
            ? {
                title: 'Verify Atlas setup',
                detail: settings.leagueName
                  ? `These Atlas bonuses haven't been verified for ${settings.leagueName}. Sync your tree to check them.`
                  : 'This session has Atlas values without a verified tree snapshot. Sync to verify them.',
              }
            : hasTree
              ? {
                  title: 'Sync Atlas setup',
                  detail: 'No Atlas setup has been synced for this session. Sync to read its allocated modifiers.',
                }
              : {
                  title: 'Set up the Atlas Tree',
                  detail: 'Build or paste your tree in Atlas Tree, then return here to sync its allocated modifiers.',
                };
  const showGuidanceAction = syncError !== null
    || syncState === 'other-league-read'
    || syncState === 'never-read'
    || syncState === 'changed-since-read'
    || syncState === 'legacy-imported';

  const refreshFromAtlas = async () => {
    if (!hasTree || refreshing) return;
    const targetNonce = sessionNonce;
    const sourceUrl = settings.atlasTreeUrl;
    setRefreshing(true);
    setSyncError(null);
    try {
      if (!window.api) throw new Error('Atlas Tree reader is unavailable');
      const result = await readAtlasStatsForLeague(sourceUrl, settings.leagueName);
      if (useSessionStore.getState().sessionNonce !== targetNonce) return;
      if (!result.groups) throw new Error(result.error ?? 'No Atlas Tree stats were found');
      const current = useSessionStore.getState();
      const patch = buildAtlasStatsSyncPatch(
        result.groups,
        sourceUrl,
        current.settings.leagueName, undefined, result.allocatedNodeIds, undefined, result.choiceEffects,
      );
      applyAtlasStatsSyncPatch(current.updateSetting, patch, 'automatic');
    } catch (error) {
      if (useSessionStore.getState().sessionNonce !== targetNonce) return;
      setSyncError(error instanceof Error ? error.message : 'Could not read Atlas Tree stats');
    } finally {
      if (useSessionStore.getState().sessionNonce === targetNonce) setRefreshing(false);
    }
  };

  const displayLeague = mapDisplayLeague(settings.leagueName, sessionLifecycle, maps.length);
  const threads = getManifest().leagueRules?.[displayLeague]?.threadSlots ? deviceInvestment(settings) : null;
  const completion = getAtlasCompletionBonus();
  const bonusLabel = `+${completion.itemQuantity}% item quantity`;
  const typeLabel = threads?.types === 1 ? 'Thread type' : 'Thread types';
  const currentCalc = syncState === 'current' ? settings.atlasStatsRead?.calc : undefined;
  const treeBonuses = currentCalc ? ([
    ['Area pack size', currentCalc.areaPackSize],
    ['Area item rarity', currentCalc.areaRarity],
    ['Threads found', currentCalc.increasedThreadsFound],
    ['Maps found', currentCalc.increasedMapsFound],
    ['Maps found per explicit modifier', currentCalc.mapsFoundPerExplicit],
  ] as const).filter(([, value]) => value) : [];
  const treeNotes = currentCalc ? [
    currentCalc.randomNotables && `${currentCalc.randomNotables} additional random notables · area effects unknown`,
    currentCalc.rerollsCorruptedRare && 'Twist of Fate · corrupted rare maps can change when opened',
  ].filter((line): line is string => typeof line === 'string') : [];
  const unverified = !!threads && !currentCalc;
  const multiplyingValue = unverified ? 'Unverified' : `+${fmt1(threads?.threadEffect ?? fragmentEffect)}%`;
  const baseEffect = fmt1((multiplier - 1) * 100);
  const breakdownMeta = unverified ? 'Unverified' : `+${baseEffect}% modifier effect`;
  const heroContext = mapSource.observed
    ? `${fmt1(effectiveMods)} effective modifiers · observed`
    : maps.length === 0
      ? `No map evidence · ${settings.mapType} provisional fallback`
      : `${fmt1(effectiveMods)} fallback modifiers · ${mapSource.source.replace('Map Log · ', '')}`;

  return (
    <Card
      ref={panelRef}
      shadow={embedded ? undefined : 'sm'}
      padding={embedded ? 0 : 'sm'}
      radius="md"
      withBorder={!embedded}
      h={embedded ? 'auto' : '100%'}
      className="atlas-calc-card atlas-calc-refined"
      style={{ background: embedded ? 'transparent' : undefined, overflow: embedded ? 'visible' : 'auto' }}
    >
      <Stack gap={8}>
        <div className="atlas-calc-hero">
          <Tooltip label={syncError ?? `${syncStatus.detail}${readDetail ? '\n' + readDetail.trim() : ''}`}
            multiline w={300} withArrow style={{ whiteSpace: 'pre-line' }}>
            <Badge
              className="atlas-calc-hero-status"
              size="xs"
              variant="light"
              color={syncError ? 'red' : syncStatus.color}
            >
              {syncError ? 'Unavailable' : syncStatus.label}
            </Badge>
          </Tooltip>
          <div className="atlas-calc-hero-main" style={{ padding: compactPanel ? '7px 8px' : '8px 10px' }}>
            <Text fw={700} className="atlas-calc-hero-value" style={{ fontSize: compactPanel ? FONT.xl : 24 }}>
              {unverified ? 'Unverified' : `${multiplier.toFixed(3)}×`}
            </Text>
            {!unverified && (multiplierResult.prefixMultiplier !== multiplier || multiplierResult.suffixMultiplier !== multiplier) &&
              <Text size="xs">Prefixes {multiplierResult.prefixMultiplier.toFixed(3)}× · Suffixes {multiplierResult.suffixMultiplier.toFixed(3)}×</Text>}
            <Text tt="uppercase" c="dimmed" className="atlas-calc-hero-label">Map modifier multiplier</Text>
            <Text size="xs" c="dimmed">Boosts scalable modifiers on your maps.</Text>
            <Text c="dimmed" className="atlas-calc-hero-context" title={heroContext}>{heroContext}</Text>
          </div>
        </div>

        {syncState === 'current' && settings.atlasStatsRead?.choiceNodeIds === undefined &&
          getManifest().atlasTrees?.[atlasVersionOf(settings.atlasTreeUrl)]?.choices &&
          <Text size="xs" c="dimmed">Full allocation unavailable. Sync the tree again to check choices reached along a path.</Text>}
        {showGuidance && (
          <div
            className={`atlas-calc-guidance${syncError ? ' is-error' : syncState === 'current' ? '' : ' is-attention'}`}
            role={syncError ? 'alert' : 'status'}
          >
            <div className="atlas-calc-guidance-main">
              <div className="atlas-calc-guidance-row">
                <div className="atlas-calc-guidance-copy">
                  <Text size="xs" fw={600}>{guidance.title}</Text>
                  <Text size="xs" c={syncError ? 'red' : 'dimmed'} className="atlas-calc-guidance-detail">
                    {guidance.detail}
                  </Text>
                </div>
                <Group gap={5} wrap="nowrap" className="atlas-calc-guidance-actions">
                  {showGuidanceAction && (hasTree ? (
                    <Button
                      size="compact-xs"
                      variant="default"
                      leftSection={<IconRefresh size={12} />}
                      loading={refreshing}
                      onClick={() => void refreshFromAtlas()}
                    >
                      Sync
                    </Button>
                  ) : (
                    <Button
                      size="compact-xs"
                      variant="default"
                      leftSection={<IconTree size={12} />}
                      onClick={() => requestPanel('atlas-tree')}
                    >
                      Open Atlas Tree
                    </Button>
                  ))}
                  {syncState === 'legacy-imported' && syncError === null && (
                    <Tooltip label="Dismiss while viewing this session">
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="gray"
                        aria-label="Dismiss legacy Atlas setup notice"
                        onClick={() => setLegacyNoticeDismissed(true)}
                      >
                        <IconX size={12} />
                      </ActionIcon>
                    </Tooltip>
                  )}
                </Group>
              </div>
            </div>
          </div>
        )}

        {showBonusHint && (
          <div className="atlas-calc-guidance atlas-calc-bonus-guidance" role="status">
            <div className="atlas-calc-guidance-row">
              <div className="atlas-calc-guidance-copy">
                <Text size="xs" fw={600}>Atlas Bonus</Text>
                <Text size="xs" c="dimmed" className="atlas-calc-guidance-detail">
                  Completed all {completion.objectives} objectives in {activeLeague}?
                </Text>
              </div>
              <Group gap={5} wrap="nowrap" className="atlas-calc-guidance-actions">
                <Button size="compact-xs" variant="light" onClick={() => setAtlasBonus(true)}>
                  Complete · {bonusLabel}
                </Button>
                <Button size="compact-xs" variant="default" onClick={() => setAtlasBonus(false)}>
                  Not yet
                </Button>
              </Group>
            </div>
          </div>
        )}

        {(treeBonuses.length > 0 || treeNotes.length > 0 || currentCalc?.additionalRandomModifier || choiceNodes.length > 0 || currentCalc?.surpassingChances) && <section aria-label="Atlas tree">
          <AtlasCalcSectionBar title="Atlas tree" meta={[treeBonuses.length + (treeBonuses.length === 1 ? " bonus" : " bonuses"), choiceNodes.length + (choiceNodes.length === 1 ? " choice" : " choices")].join(" · ")} open={treeOpen}
            onClick={() => setTreeOpen(open => !open)} />
          {treeOpen && <Stack gap="xs" className="atlas-calc-section-content atlas-calc-tree-groups">
            {(treeBonuses.length > 0 || treeNotes.length > 0 || currentCalc?.additionalRandomModifier) && <section aria-label="Atlas tree bonuses">
              <Text size="xs" fw={600}>Atlas tree bonuses</Text>
              <dl className="atlas-tree-bonus-rows">{treeBonuses.map(([name, value]) =>
                <div key={name}><dt>{name}</dt><dd>+{value}%</dd></div>)}</dl>
              {currentCalc?.additionalRandomModifier && <details className="atlas-calc-disclosure">
                <summary>Shaping the Valleys <strong>Allocated</strong></summary>
                <Text size="xs" c="dimmed">Adds a random modifier when the map opens. Mounting Modifiers counts the modifiers on the map item.</Text>
              </details>}
              {treeNotes.map(line => <Text key={line} size="xs" c="dimmed">{line}</Text>)}
            </section>}
            {choiceNodes.length > 0 && <section aria-label="Atlas choices">
              <Text size="xs" fw={600}>Atlas choices</Text>
              {choiceNodes.map(node => {
                const label = atlasCalcChoiceLabel(node.name, node.value);
                return (label !== node.value || node.conflictHint)
                  ? <details key={node.id} className="atlas-calc-disclosure">
                      <summary>{node.name}<strong>{label}</strong></summary>
                      <Text size="xs" c="dimmed" style={{ whiteSpace: 'pre-line' }}>{node.conflictHint ?? node.value}</Text>
                    </details>
                  : <Group key={node.id} justify="space-between" gap={4}>
                      <Text size="xs">{node.name}</Text><Text size="xs" fw={600}>{label}</Text>
                    </Group>;
              })}
            </section>}
            <SurpassingChanceSection chances={currentCalc?.surpassingChances} />
          </Stack>}
        </section>}
        <section aria-label="How it’s calculated">
          <AtlasCalcSectionBar title="How it’s calculated" meta={breakdownMeta} open={breakdownOpen}
            onClick={() => setBreakdownOpen(open => !open)} />
          {breakdownOpen && <div className="atlas-calc-section-content">
            {autoDetectMsg && <Text size="xs" c="teal">{autoDetectMsg}</Text>}
            <SourceRow name="Map modifiers" value={mapSource.value} source={mapSource.source}
              detail={mapSource.detail} active={mapSource.observed} />
            {!threads && <SourceRow name="Scarab of Risk" value={riskScarabs ? `+${scarabOfRiskMods} modifiers` : 'None'}
              source={`Investment · ${riskScarabs} ${riskScarabs === 1 ? 'scarab' : 'scarabs'}`}
              detail="Each Cartography Scarab of Risk adds two explicit modifiers before Mounting Modifiers is calculated."
              active={riskScarabs > 0} />}
            <Text size="xs" fw={600} mt={6}>{syncState === 'current' ? 'From your synced Atlas tree' : atlasSource}</Text>
            <SourceRow name="Mounting Modifiers" value={settings.mountingModifiers ? `+${fmt1(mountBonus)}%` : 'Off'}
              source={`${fmt1(effectiveMods)} effective modifiers × 2%`} detail={atlasSource} active={mountBonus > 0} />
            <SourceRow name="Multiplying Modifiers" value={multiplyingValue}
              source={threads ? `${threads.types} ${typeLabel}${currentCalc?.threadRules?.effectPerType ? ' × ' + currentCalc.threadRules.effectPerType + '%' : ''}`
                : `${fragmentCount} fragments × ${MULTIPLYING_EFFECT_PER_FRAGMENT}%`}
              detail={threads ? 'Distinct active Thread types in Investment.' :
                `${fragmentSourceLabel(fragmentCountSource, fragmentCount)}. Legacy/imported counts are used only when Investment has no occupied slots.`}
              active={(threads?.threadEffect ?? fragmentEffect) > 0} />
            <SourceRow name={threads ? 'Flat explicit modifier effect' : 'Small modifier nodes'} value={`+${fmt1(nodeEffect)}%`}
              source={threads ? '' : `${settings.smallNodesAllocated} nodes × 2%`} detail={atlasSource} active={nodeEffect > 0} />
            <Group justify="space-between" className="atlas-calc-total">
              <Text size="xs" fw={600}>All scalable modifiers</Text>
              <Text size="xs" fw={700}>{unverified ? 'Unverified' : `+${baseEffect}%`}</Text>
            </Group>
            {(['prefix', 'suffix'] as const).map(side => {
              const effect = multiplierResult[side === 'prefix' ? 'prefixMultiplier' : 'suffixMultiplier'] - multiplier;
              return !unverified && effect > 0 && <SourceRow key={side} name="Malignant Modifiers"
                source={side === 'prefix' ? 'Additional effect on prefixes' : 'Additional effect on suffixes'}
                value={`+${fmt1(effect * 100)}%`} detail={atlasSource} active />;
            })}
          </div>}
        {(breakdownOpen || !settings.atlasBonus) && <div className="atlas-calc-bonus-row">
          <div>
            <Text size="xs" fw={600}>Atlas Bonus</Text>
            <Text size="xs" c="dimmed" className="atlas-calc-source-label">
              {activeLeague ? `${activeLeague} league preference` : 'League preference'} · Quantity only
            </Text>
          </div>
          <Tooltip label={`Completing all ${completion.objectives} Atlas Bonus Objectives grants ${bonusLabel}. Atlas progress resets each league.`} multiline w={260}>
            <Switch
              size="xs"
              aria-label="Atlas Bonus"
              checked={settings.atlasBonus}
              onChange={(event) => setAtlasBonus(event.currentTarget.checked)}
              label={settings.atlasBonus ? bonusLabel : 'Off'}
              labelPosition="left"
            />
          </Tooltip>
        </div>}
        </section>
      </Stack>
    </Card>
  );
};
