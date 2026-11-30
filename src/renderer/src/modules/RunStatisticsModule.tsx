import { currentLeagueSync, KNOWN_LEAGUES } from '../utils/league';
import { getManifest } from '../utils/gameData';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Collapse,
  Group,
  Modal,
  NumberInput,
  Paper,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronDown, IconMinus, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMemo, useState, type ReactNode } from 'react';
import { RunTimerPanel } from '../components/RunTimerPanel';
import { RunStatisticsSetupReadiness } from '../components/RunStatisticsSetupReadiness';
import type {
  EncounterFamily,
  RunStatisticsSetupAttribution,
  RunStatisticsSetupCategory,
  RunStatisticsSetupContext,
  ScarabSlot,
} from '../types';
import { useSessionKeys } from '../store/useSessionStore';
import { useRepositorySessions } from '../repository/useRepositorySessions';
import {
  ATLAS_ANOMALIES,
  encounterCounterFields,
  MERCENARY_ARCHETYPES,
  hasManualStatistics,
  mercenaryProfile,
  totalAtlasAnomalies,
  totalMercenaryEncounters,
  type ManualStatisticField,
} from '../utils/manualStatistics';
import {
  buildBestiaryRateModel,
  summarizeConfirmedEncounters,
  aggregateRunStatisticsSessions,
  collectRunStatisticsSessions,
  deriveMercenaryScarabSetup,
  deriveMercenaryTargetingImpact,
  deriveValuableBeastGains,
  estimateBestiaryEncounter,
  observedRatePercent,
  formatMercenaryObservations,
  totalValuableBeastGains,
} from '../utils/runStatistics';
import './RunStatisticsModule.css';
import { encounterFamilyLabels } from '../utils/mapParser';

const COUNTER_FIELDS: Array<{
  field: ManualStatisticField;
  label: string;
}> = [
  { field: 'starfallCraters', label: 'Starfall Craters' },
  { field: 'svalinnDrops', label: 'Svalinn drops' },
  { field: 'wildwoodEncounters', label: 'Wildwood encounters' },
];

const validPositiveInteger = (value: number | string): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

const formatPercent = (value: number | null): string =>
  value === null ? 'rate unavailable' : `${value.toFixed(1)}%`;

const formatCollapsedRate = (
  count: number,
  denominator: number,
  label: string,
): string => `${count.toLocaleString()} ${label} · ${formatPercent(observedRatePercent(count, denominator))}`;

const formatDecimal = (value: number): string => value.toLocaleString(undefined, {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const setupScarabSlots = (context: RunStatisticsSetupContext): ScarabSlot[] =>
  context.scarabNames.map((name) => ({ name, cost: 0 }));

const atlasSourceIdentity = (url: string | null): string => {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const version = parsed.searchParams.get('v');
    const allocation = parsed.hash.slice(1);
    const allocationLabel = allocation.length > 0
      ? `${allocation.slice(0, 8)}${allocation.length > 8 ? '…' : ''}`
      : 'no allocation hash';
    return ` · ${version ?? 'unknown version'} · tree ${allocationLabel}`;
  } catch {
    return '';
  }
};

function recordedChoiceLabels(context: RunStatisticsSetupContext): string {
  if (!context.atlasChoiceIds || !context.atlasTreeUrl) return 'Not recorded';
  const version = new URL(context.atlasTreeUrl).searchParams.get('v') ?? '';
  const choices = getManifest().atlasTrees?.[version]?.choices;
  return Object.entries(context.atlasChoiceIds).map(([node, answer]) =>
    choices?.[node]?.options.find(option => option.id === answer)?.text ?? `Node ${node}, option ${answer}`
  ).join(' · ');
}

const modelEligibleContext = (
  attribution: RunStatisticsSetupAttribution | undefined,
): RunStatisticsSetupContext | null => (
  attribution
  && !attribution.legacyUnattributed
  && !attribution.overflowed
  && attribution.contexts.length === 1
  && attribution.contexts[0].modelRevision === 'allflame-v1'
  && !getManifest().leagueRules?.[attribution.contexts[0].leagueName]?.threadSlots
    ? attribution.contexts[0]
    : null
);

interface SetupContextBlockProps {
  attribution?: RunStatisticsSetupAttribution;
  category: RunStatisticsSetupCategory;
  hasObservedResult: boolean;
  isGlobal: boolean;
}

const SetupContextBlock = ({
  attribution,
  category,
  hasObservedResult,
  isGlobal,
}: SetupContextBlockProps) => {
  const contexts = attribution?.contexts ?? [];
  const sourceLabel = category === 'beasts'
    ? 'Baseline/Return CSV imports'
    : 'authored counter updates that add observations';
  return (
    <>
      <Text className="run-statistics-subheading" size="xs" fw={700}>Setup context</Text>
      <Paper className="run-statistics-technical-panel" withBorder p="xs">
        {isGlobal ? (
          <Text size="xs" c="dimmed">
            Setup evidence remains attached to each individual session. This combined view does not
            merge distinct Atlas and map investment configurations into one implied setup.
          </Text>
        ) : contexts.length === 0 ? (
          <Text size="xs" c="dimmed">
            {hasObservedResult
              ? 'Unattributed legacy result. The current/final session setup is deliberately not applied retroactively.'
              : `No recorded setup yet. Atlas and map investment details will be captured from ${sourceLabel}.`}
          </Text>
        ) : (
          <Stack gap={4}>
            {contexts.map((context, index) => (
              <Box key={`${context.modelRevision}-${index}`}>
                <Text size="xs" fw={600}>
                  {contexts.length > 1 ? `Recorded setup ${index + 1}` : 'Recorded setup'} · {context.leagueName}
                </Text>
                <Text size="xs" c="dimmed" title={context.atlasTreeUrl ?? undefined}>
                  Atlas: {context.atlasSource === 'path-of-pathing'
                    ? `Path of Pathing Show stats${atlasSourceIdentity(context.atlasTreeUrl)}`
                    : 'not captured'}
                  {context.atlasDetectedTags.length > 0
                    ? ` · ${context.atlasDetectedTags.join(', ')}`
                    : ''}
                </Text>
                <Text size="xs" c="dimmed">
                  {context.modelRevision === 'observations-v1' && <>Atlas choices: {recordedChoiceLabels(context)}<br /></>}
                  {context.deviceItems ? 'Device: ' + (context.deviceItems.join(' · ') || 'none configured')
                    : getManifest().leagueRules?.[context.leagueName]?.threadSlots ? 'Device items unrecorded' : 'Scarabs: ' + (context.scarabNames.join(' · ') || 'none occupied')}
                  {' · '}source {context.captureSource === 'loot-snapshots'
                    ? 'loot snapshots'
                    : 'manual entry'}
                  {' · '}model {context.modelRevision}
                </Text>
              </Box>
            ))}
          </Stack>
        )}
      </Paper>
    </>
  );
};

const DataQualityBlock = ({
  attribution,
  category,
  hasObservedResult,
  isGlobal,
}: SetupContextBlockProps) => {
  const contexts = attribution?.contexts ?? [];
  const sourceLabel = category === 'beasts'
    ? 'Baseline/Return CSV imports'
    : 'authored counter updates that add observations';
  return (
    <>
      <Text className="run-statistics-subheading" size="xs" fw={700}>Data quality</Text>
      <Paper className="run-statistics-technical-panel" withBorder p="xs">
        <Text size="xs" c="dimmed">
          {isGlobal
            ? 'Observed totals use only explicitly reporting sessions. Setup differences are not normalized or presented as causal.'
            : attribution?.overflowed
              ? 'More setup changes were observed than the bounded record retains. Model and normalization are disabled.'
              : attribution?.legacyUnattributed
                ? 'Some results predate setup capture. Current settings are not substituted; model and normalization are disabled.'
                : contexts.length > 1
                  ? `${contexts.length} setup contexts were recorded. The total and Map Log denominator cannot be split between them, so model and normalization are disabled.`
                  : contexts.length === 1
                    ? `One setup was captured from ${sourceLabel}. The full Map Log remains the denominator; this is setup provenance, not a per-map timing boundary.`
                    : hasObservedResult
                      ? 'No historical setup evidence exists for this result. Only the observed value is shown.'
                      : 'No observed result has been reported for this category.'}
        </Text>
      </Paper>
    </>
  );
};

interface TechnicalDetailsProps extends SetupContextBlockProps {
  children: ReactNode;
}

const TechnicalDetails = ({
  attribution,
  hasObservedResult,
  isGlobal,
  children,
}: TechnicalDetailsProps) => {
  const contexts = attribution?.contexts ?? [];
  const status = isGlobal
    ? { label: 'Per session', color: 'gray' }
    : attribution?.overflowed
      ? { label: 'Evidence limit', color: 'red' }
      : attribution?.legacyUnattributed
        ? { label: 'Legacy evidence', color: 'yellow' }
        : contexts.length > 1
          ? { label: 'Mixed setup', color: 'yellow' }
          : contexts.length === 1
            ? { label: 'Setup recorded', color: 'gray' }
            : hasObservedResult
              ? { label: 'Setup unavailable', color: 'yellow' }
              : { label: 'No observations', color: 'gray' };

  return (
    <details className="run-statistics-technical-details">
      <summary className="run-statistics-technical-summary">
        <Group component="span" justify="space-between" gap="xs" wrap="nowrap">
          <Group component="span" gap={6} wrap="nowrap">
            <IconChevronDown className="run-statistics-technical-chevron" size={14} aria-hidden />
            <Text component="span" size="xs" fw={650}>Setup &amp; data quality</Text>
          </Group>
          <Badge size="xs" variant="outline" color={status.color}>{status.label}</Badge>
        </Group>
      </summary>
      <Stack className="run-statistics-technical-content" gap="xs">
        {children}
      </Stack>
    </details>
  );
};

type StatisticsSectionId = 'confirmed' | 'kalguuran' | 'observed' | 'anomalies' | 'beasts' | 'mercenaries';
type StatisticsView = 'session' | 'all';

interface StatisticsSectionProps {
  id: StatisticsSectionId;
  title: string;
  description: string;
  badge?: ReactNode;
  opened: boolean;
  onToggle: (id: StatisticsSectionId) => void;
  children: ReactNode;
}

const StatisticsSection = ({
  id,
  title,
  description,
  badge,
  opened,
  onToggle,
  children,
}: StatisticsSectionProps) => (
  <Box component="section" className="run-statistics-section" data-open={opened || undefined}>
    <UnstyledButton
      className="run-statistics-section-header"
      w="100%"
      aria-expanded={opened}
      aria-controls={`run-statistics-${id}`}
      onClick={() => onToggle(id)}
    >
      <Group justify="space-between" align="center" wrap="nowrap" gap="xs">
        <Group align="center" wrap="nowrap" gap="xs" style={{ minWidth: 0 }}>
          <IconChevronDown
            className="run-statistics-section-chevron"
            size={16}
            aria-hidden
            style={{
              flexShrink: 0,
              transform: opened ? 'rotate(0deg)' : 'rotate(-90deg)',
              transition: 'transform 120ms ease',
            }}
          />
          <Box style={{ minWidth: 0 }}>
            <Text size="sm" fw={700}>{title}</Text>
            <Text size="xs" c="dimmed">{description}</Text>
          </Box>
        </Group>
        {badge}
      </Group>
    </UnstyledButton>
    <Collapse in={opened} id={`run-statistics-${id}`}>
      <Box className="run-statistics-section-content">{children}</Box>
    </Collapse>
  </Box>
);

export const RunStatisticsModule = () => {
  const {
    maps,
    baselineItems,
    lootItems,
    manualStatistics,
    repositorySessions,
    activeSessionId,
    setManualStatistic,
    setRunStatisticsInfoDismissed,
    setBeastStatisticsInfoDismissed,
    addManualAtlasAnomalyCount,
    setManualAtlasAnomalyCount,
    addManualMercenaryCount,
    setManualMercenaryCount,
    clearManualStatistics,
  } = useSessionKeys(
    'maps',
    'baselineItems',
    'lootItems',
    'manualStatistics',
    'repositorySessions',
    'activeSessionId',
    'setManualStatistic',
    'setRunStatisticsInfoDismissed',
    'setBeastStatisticsInfoDismissed',
    'addManualAtlasAnomalyCount',
    'setManualAtlasAnomalyCount',
    'addManualMercenaryCount',
    'setManualMercenaryCount',
    'clearManualStatistics',
  );
  const [anomalyName, setAnomalyName] = useState<string | null>(null);
  const [anomalyAmount, setAnomalyAmount] = useState<number | string>(1);
  const [mercenaryArchetype, setMercenaryArchetype] = useState<string | null>(null);
  const [mercenaryAmount, setMercenaryAmount] = useState<number | string>(1);
  const sessionLeague = useSessionKeys('settings').settings.leagueName;
  const [leagueFilter, setLeagueFilter] = useState(() => currentLeagueSync() || sessionLeague || KNOWN_LEAGUES[0]);
  const [statisticsView, setStatisticsView] = useState<StatisticsView>('session');
  const [openSections, setOpenSections] = useState<Record<StatisticsSectionId, boolean>>({
    confirmed: true,
    kalguuran: false,
    observed: true,
    anomalies: false,
    beasts: false,
    mercenaries: false,
  });
  const [clearOpen, { open: openClear, close: closeClear }] = useDisclosure(false);

  const toggleSection = (id: StatisticsSectionId): void => {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  };

  const isGlobal = statisticsView === 'all';
  const repositorySessionIds = useMemo(
    () => repositorySessions.filter(({ status }) => status === 'ready').map(({ id }) => id),
    [repositorySessions],
  );
  const {
    sessions: savedSessions,
    loading: globalLoading,
    error: globalLoadError,
  } = useRepositorySessions(repositorySessionIds, isGlobal);
  const globalStatistics = useMemo(() => aggregateRunStatisticsSessions(
    collectRunStatisticsSessions({
      league: sessionLeague, maps, mapCount: maps.length,
      manualStatistics,
      baselineItems,
      lootItems,
    }, activeSessionId, savedSessions).filter(session => !leagueFilter || session.league === leagueFilter),
  ), [activeSessionId, baselineItems, lootItems, manualStatistics, maps, savedSessions, leagueFilter, sessionLeague]);
  const mapCount = isGlobal ? globalStatistics.mapCount : maps.length;
  const sessionEncounters = useMemo(() => summarizeConfirmedEncounters(maps), [maps]);
  const encounters = isGlobal ? globalStatistics.confirmedEncounters : sessionEncounters;
  const sessionAnomalyRows = useMemo(() => [...(manualStatistics.atlasAnomalies ?? [])].sort(
    (left, right) => left.name.localeCompare(right.name),
  ), [manualStatistics.atlasAnomalies]);
  const anomalyRows = isGlobal
    ? globalStatistics.atlasAnomalies
    : sessionAnomalyRows.map((row) => ({ ...row, mapCount, sessionCount: 1 }));
  const anomalyTotal = isGlobal
    ? globalStatistics.anomalyTotal
    : totalAtlasAnomalies(manualStatistics);
  const anomalyMapCount = isGlobal ? globalStatistics.anomalyMapCount : mapCount;
  const sessionMercenaryRows = useMemo(() => [...(manualStatistics.mercenaries ?? [])].sort(
    (left, right) => left.archetype.localeCompare(right.archetype),
  ), [manualStatistics.mercenaries]);
  const mercenaryRows = isGlobal
    ? globalStatistics.mercenaries
    : sessionMercenaryRows.map((row) => ({ ...row, mapCount, sessionCount: 1 }));
  const mercenaryTotal = isGlobal
    ? globalStatistics.mercenaryTotal
    : totalMercenaryEncounters(manualStatistics);
  const mercenaryMapCount = isGlobal ? globalStatistics.mercenaryMapCount : mapCount;
  const sessionBeastGains = useMemo(
    () => deriveValuableBeastGains(baselineItems, lootItems),
    [baselineItems, lootItems],
  );
  const beastGains = isGlobal ? globalStatistics.beastGains : sessionBeastGains;
  const beastMapCount = isGlobal ? globalStatistics.beastMapCount : mapCount;
  const beastTotal = totalValuableBeastGains(beastGains);
  const kalguuranSetup = manualStatistics.setupProvenance?.kalguuran;
  const wildwoodSetup = manualStatistics.setupProvenance?.wildwood;
  const anomalySetup = manualStatistics.setupProvenance?.anomalies;
  const beastSetup = manualStatistics.setupProvenance?.beasts;
  const mercenarySetup = manualStatistics.setupProvenance?.mercenaries;
  const beastSetupContext = modelEligibleContext(beastSetup);
  const mercenarySetupContext = modelEligibleContext(mercenarySetup);
  const beastModel = useMemo(() => (
    beastSetupContext?.bestiaryAtlasSetup
      ? buildBestiaryRateModel(
        beastSetupContext.bestiaryAtlasSetup,
        setupScarabSlots(beastSetupContext),
      )
      : null
  ), [beastSetupContext]);
  const mercenaryScarabSetup = useMemo(
    () => deriveMercenaryScarabSetup(
      mercenarySetupContext ? setupScarabSlots(mercenarySetupContext) : [],
    ),
    [mercenarySetupContext],
  );
  const mercenaryAtlasSetup = mercenarySetupContext?.mercenaryAtlasSetup;
  const hasLootSnapshots = isGlobal
    ? globalStatistics.beastSessionCount > 0
    : baselineItems.length > 0 && lootItems.length > 0;
  const hasStatistics = hasManualStatistics(manualStatistics);
  const canAddAnomaly = anomalyName !== null && validPositiveInteger(anomalyAmount);
  const canAddMercenary = mercenaryArchetype !== null && validPositiveInteger(mercenaryAmount);
  const starfallMetric = globalStatistics.counters.starfallCraters;
  const starfallReported = isGlobal
    ? starfallMetric.sessionCount > 0
    : manualStatistics.starfallCraters !== undefined;
  const starfallCount = isGlobal
    ? starfallMetric.count
    : manualStatistics.starfallCraters ?? 0;
  const starfallMapCount = isGlobal ? starfallMetric.mapCount : mapCount;
  const wildwoodMetric = globalStatistics.counters.wildwoodEncounters;
  const wildwoodReported = isGlobal
    ? wildwoodMetric.sessionCount > 0
    : manualStatistics.wildwoodEncounters !== undefined;


  const addAnomaly = (): void => {
    if (!anomalyName || !validPositiveInteger(anomalyAmount)) return;
    addManualAtlasAnomalyCount(anomalyName, anomalyAmount);
    setAnomalyName(null);
    setAnomalyAmount(1);
  };

  const addMercenary = (): void => {
    if (!mercenaryArchetype || !validPositiveInteger(mercenaryAmount)) return;
    addManualMercenaryCount(mercenaryArchetype, mercenaryAmount);
    setMercenaryArchetype(null);
    setMercenaryAmount(1);
  };

  const counterDescription = (field: ManualStatisticField): string => {
    if (isGlobal) {
      const metric = globalStatistics.counters[field];
      if (metric.sessionCount === 0) return 'Not recorded in any session';
      const sessionText = `${metric.sessionCount.toLocaleString()} ${metric.sessionCount === 1 ? 'session' : 'sessions'}`;
      if (field === 'svalinnDrops') {
        if (!globalStatistics.svalinnDenominatorComplete) {
          return `${metric.count.toLocaleString()} total · rate unavailable because at least one reporting session has no Crater count`;
        }
        return globalStatistics.svalinnCraterCount > 0
          ? `${metric.count.toLocaleString()} / ${globalStatistics.svalinnCraterCount.toLocaleString()} recorded Craters · ${formatPercent(observedRatePercent(metric.count, globalStatistics.svalinnCraterCount))} · ${sessionText}`
          : `Record Starfall Craters in the ${sessionText} reporting Svalinn`;
      }
      return metric.mapCount > 0
        ? `${metric.count.toLocaleString()} / ${metric.mapCount.toLocaleString()} tracked maps · ${formatPercent(observedRatePercent(metric.count, metric.mapCount))} · ${sessionText}`
        : `${metric.count.toLocaleString()} recorded · add maps to calculate the rate`;
    }
    const value = manualStatistics[field];
    if (value === undefined) return 'Not recorded';
    if (field === 'svalinnDrops') {
      const craters = manualStatistics.starfallCraters;
      return craters !== undefined && craters > 0
        ? `${value.toLocaleString()} / ${craters.toLocaleString()} Craters · ${formatPercent(observedRatePercent(value, craters))}`
        : 'Record Starfall Craters for the drop rate';
    }
    return mapCount > 0
      ? `${value.toLocaleString()} / ${mapCount.toLocaleString()} maps · ${formatPercent(observedRatePercent(value, mapCount))}`
      : 'Add maps to calculate the rate';
  };

  return (
    <div className="run-statistics-root">
      <Modal opened={clearOpen} onClose={closeClear} title="Clear manual run statistics?" size="sm">
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            This removes manual encounter counts, Starfall, Svalinn, Atlas anomaly, and Mercenary values from
            the current session. Loot-derived beast gains are unaffected. This cannot be undone.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={closeClear}>Cancel</Button>
            <Button
              color="red"
              onClick={() => {
                clearManualStatistics();
                closeClear();
              }}
            >
              Clear manual statistics
            </Button>
          </Group>
        </Stack>
      </Modal>

      <ScrollArea className="run-statistics-scroll" type="auto" offsetScrollbars>
        <div className="run-statistics-workspace">
          <Group className="run-statistics-toolbar" justify="space-between" align="center" wrap="wrap" gap="xs">
            <Group gap="sm" wrap="wrap">
              <SegmentedControl
                size="xs"
                value={statisticsView}
                data={[
                  { label: 'Session', value: 'session' },
                  { label: 'All sessions', value: 'all' },
                ]}
                onChange={(value) => setStatisticsView(value as StatisticsView)}
              />
              {isGlobal && <Select size="xs" aria-label="League" value={leagueFilter} allowDeselect={false}
                data={[{value:'',label:'All leagues'}, ...[...new Set([leagueFilter,sessionLeague,...KNOWN_LEAGUES,...Object.values(savedSessions).map(s=>s.settings?.leagueName)].filter((name): name is string => !!name))].map(name=>({value:name,label:name}))]}
                onChange={value => setLeagueFilter(value ?? '')} />}
              <Text size="xs" c="dimmed">
                {isGlobal
                  ? `${globalStatistics.sessionCount.toLocaleString()} sessions · ${globalStatistics.mapCount.toLocaleString()} maps`
                  : `${maps.length.toLocaleString()} maps in this session`}
              </Text>
            </Group>
            <Tooltip label={
              isGlobal
                ? 'Switch to Session to edit or clear its manual statistics'
                : hasStatistics
                  ? 'Clear manual statistics'
                  : 'Nothing recorded manually'
            }>
              <Button
                className="run-statistics-destructive"
                size="compact-xs"
                variant="subtle"
                disabled={isGlobal || !hasStatistics}
                leftSection={<IconTrash size={13} />}
                onClick={openClear}
              >
                Clear manual
              </Button>
            </Tooltip>
          </Group>

          <RunTimerPanel />

          {!isGlobal && <RunStatisticsSetupReadiness />}

          {!manualStatistics.infoDismissed && (
            <Alert
              className="run-statistics-intro"
              color="gray"
              variant="light"
              withCloseButton
              closeButtonLabel="Dismiss Run Statistics information for this session"
              onClose={() => setRunStatisticsInfoDismissed(true)}
            >
              <Text size="xs">
                Captured map modifiers come from Map Capture. You can also record encounters manually.
                Valuable beast gains come from Baseline and Return loot snapshots. All sessions is
                read-only and combines each explicitly reported metric without treating missing values
                as zero. Svalinn uses recorded Craters. Manual counts stay in Ledger.
              </Text>
            </Alert>
          )}

          {isGlobal && globalLoading && (
            <Text size="xs" c="dimmed">Loading saved-session statistics...</Text>
          )}
          {isGlobal && globalLoadError && (
            <Alert color="red" variant="light"><Text size="xs">{globalLoadError}</Text></Alert>
          )}

          <div className="run-statistics-sections">
          <StatisticsSection
            id="confirmed"
            title="Captured map modifiers"
            description="Maps that rolled an explicit encounter modifier. A map can count toward several families."
            badge={<Badge size="sm" variant="light" color="gray">{encounters.readable} readable · {mapCount - encounters.readable} unknown</Badge>}
            opened={openSections.confirmed}
            onToggle={toggleSection}
          >
            {encounters.readable > 0 ? (
              <Stack gap={4}>
                {Object.entries(encounters.counts).map(([family, count]) => (
                  <Group key={family} justify="space-between">
                    <Text size="xs">{encounterFamilyLabels[family as EncounterFamily]}</Text>
                    <Text size="xs">{count} / {encounters.readable} maps</Text>
                  </Group>
                ))}
              </Stack>
            ) : (
              <Text size="xs" c="dimmed">{mapCount ? 'No readable map modifiers in these captures.' : 'Capture a map to see its encounter modifiers.'}</Text>
            )}
          </StatisticsSection>
          <StatisticsSection id="observed" title="Observed encounters" description="Manually recorded encounters per map."
            badge={null} opened={openSections.observed} onToggle={toggleSection}>
            {Object.entries(encounterCounterFields).map(([family, field]) => {
              const label = encounterFamilyLabels[family as EncounterFamily];
              const metric = globalStatistics.counters[field];
              return <Group key={field} gap="xs" justify="space-between" mt={4}>
                <Text size="xs">{label}</Text>
                {isGlobal ? <Text size="xs">{metric.sessionCount ? counterDescription(field) : 'Not recorded'}</Text>
                  : <Group gap={4}>
                    {manualStatistics[field] !== undefined && mapCount > 0 && <Text size="xs" c="dimmed">{formatPercent(observedRatePercent(manualStatistics[field]!, mapCount))}</Text>}
                    <ActionIcon variant="default" size="sm" aria-label={'Subtract one ' + label} disabled={!manualStatistics[field]}
                      onClick={() => setManualStatistic(field, Math.max(0, (manualStatistics[field] ?? 0) - 1))}><IconMinus size={14} /></ActionIcon>
                    <NumberInput aria-label={label + ' manually observed'} size="xs" w={75}
                    placeholder="—" min={0} allowNegative={false} allowDecimal={false} hideControls
                    value={manualStatistics[field] ?? ''} onChange={value => setManualStatistic(field,
                      typeof value === 'number' && Number.isSafeInteger(value) ? value : null)} />
                    <ActionIcon variant="default" size="sm" aria-label={'Add one ' + label}
                      onClick={() => setManualStatistic(field, (manualStatistics[field] ?? 0) + 1)}><IconPlus size={14} /></ActionIcon></Group>}
              </Group>;
            })}
            <TechnicalDetails
              attribution={wildwoodSetup}
              category="wildwood"
              hasObservedResult={wildwoodReported}
              isGlobal={isGlobal}
            >
            <SetupContextBlock
              attribution={wildwoodSetup}
              category="wildwood"
              hasObservedResult={wildwoodReported}
              isGlobal={isGlobal}
            />
            <Text className="run-statistics-subheading" size="xs" fw={700}>Model / normalization</Text>
            <Paper className="run-statistics-technical-panel" withBorder p="xs">
              <Text size="xs" c="dimmed">
                The rate counts recorded Wildwood encounters. Atlas choices and map investment are recorded separately.
                {!isGlobal && modelEligibleContext(wildwoodSetup)?.scarabNames.includes('Scarab of Wisps') &&
                  ' The recorded Scarab of Wisps pre-empowers monsters with wisps.'}
              </Text>
            </Paper>
            <DataQualityBlock
              attribution={wildwoodSetup}
              category="wildwood"
              hasObservedResult={wildwoodReported}
              isGlobal={isGlobal}
            />
            </TechnicalDetails>
          </StatisticsSection>
          <StatisticsSection
            id="kalguuran"
            title="Kalguuran"
            description="Record Starfall Craters and Svalinn drops from The Black Knight."
            badge={(
              <Badge size="sm" variant="light" color="yellow" style={{ flexShrink: 0 }}>
                {starfallReported
                  ? formatCollapsedRate(
                    starfallCount,
                    starfallMapCount,
                    starfallCount === 1 ? 'Crater' : 'Craters',
                  )
                  : 'Not recorded'}
              </Badge>
            )}
            opened={openSections.kalguuran}
            onToggle={toggleSection}
          >
            <div className="run-statistics-observed">
            <Text className="run-statistics-subheading" size="xs" fw={700} mb={4}>Observed</Text>
            <Paper className="run-statistics-observed-panel" withBorder p="xs">
              <Text size="xs" fw={600}>Starfall Crater</Text>
              <Text size="xs" c="dimmed" mb="xs">
                Crater chance uses the Map Log; Svalinn is a Black Knight outcome within recorded Craters.
              </Text>
              <Box
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: 'var(--mantine-spacing-sm)',
                }}
              >
                {COUNTER_FIELDS.filter(({ field }) => field !== 'wildwoodEncounters').map(({ field, label }) => {
                  if (isGlobal) {
                    const metric = globalStatistics.counters[field];
                    return (
                      <Paper key={field} withBorder p="xs">
                        <Text size="xs" fw={600}>{label}</Text>
                        <Text size="sm" fw={700}>
                          {metric.sessionCount > 0 ? metric.count.toLocaleString() : 'Not recorded'}
                        </Text>
                        <Text size="xs" c="dimmed">{counterDescription(field)}</Text>
                      </Paper>
                    );
                  }
                  return (
                    <NumberInput
                      key={field}
                      size="xs"
                      label={label}
                      description={counterDescription(field)}
                      value={manualStatistics[field] ?? ''}
                      min={0}
                      step={1}
                      allowDecimal={false}
                      allowNegative={false}
                      thousandSeparator=","
                      onChange={(next) => {
                        setManualStatistic(
                          field,
                          typeof next === 'number' && Number.isSafeInteger(next) ? next : null,
                        );
                      }}
                    />
                  );
                })}
              </Box>
            </Paper>
            </div>
            <TechnicalDetails
              attribution={kalguuranSetup}
              category="kalguuran"
              hasObservedResult={starfallReported || (!isGlobal && manualStatistics.svalinnDrops !== undefined)}
              isGlobal={isGlobal}
            >
            <SetupContextBlock
              attribution={kalguuranSetup}
              category="kalguuran"
              hasObservedResult={starfallReported || (!isGlobal && manualStatistics.svalinnDrops !== undefined)}
              isGlobal={isGlobal}
            />
            <Text className="run-statistics-subheading" size="xs" fw={700}>Model / normalization</Text>
            <Paper className="run-statistics-technical-panel" withBorder p="xs">
              <Text size="xs" c="dimmed">
                Observed Crater rate uses the Map Log and Svalinn uses recorded Craters. Rates use the observed counts without an Atlas or investment adjustment.
              </Text>
            </Paper>
            <DataQualityBlock
              attribution={kalguuranSetup}
              category="kalguuran"
              hasObservedResult={starfallReported || (!isGlobal && manualStatistics.svalinnDrops !== undefined)}
              isGlobal={isGlobal}
            />
            </TechnicalDetails>
          </StatisticsSection>



          <StatisticsSection
            id="anomalies"
            title="Anomalies"
            description="Each named Atlas anomaly shown as an observed percentage of maps."
            badge={(
              <Badge size="sm" variant="light" color="violet" style={{ flexShrink: 0 }}>
                {formatCollapsedRate(anomalyTotal, anomalyMapCount, 'Total')}
              </Badge>
            )}
            opened={openSections.anomalies}
            onToggle={toggleSection}
          >
            <div className="run-statistics-observed">
            <Text className="run-statistics-subheading" size="xs" fw={700} mb={4}>Observed</Text>
            {!isGlobal && (
              <Box
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(180px, 2fr) minmax(90px, 1fr) auto',
                  gap: 'var(--mantine-spacing-xs)',
                  alignItems: 'end',
                }}
              >
                <Select
                  size="xs"
                  label="Anomaly"
                  placeholder="Search anomalies"
                  searchable
                  clearable
                  data={[...ATLAS_ANOMALIES]}
                  value={anomalyName}
                  onChange={setAnomalyName}
                />
                <NumberInput
                  size="xs"
                  label="Count"
                  value={anomalyAmount}
                  min={1}
                  step={1}
                  allowDecimal={false}
                  allowNegative={false}
                  thousandSeparator=","
                  onChange={setAnomalyAmount}
                />
                <Button
                  size="xs"
                  leftSection={<IconPlus size={14} />}
                  disabled={!canAddAnomaly}
                  onClick={addAnomaly}
                >
                  Add
                </Button>
              </Box>
            )}
            {anomalyRows.length > 0 ? (
              <Stack gap={6} mt="xs">
                {anomalyRows.map((row) => (
                  <Paper key={row.name} withBorder p="xs">
                    <Group justify="space-between" wrap="wrap" gap="xs">
                      <Box style={{ flex: 1, minWidth: 160 }}>
                        <Text size="xs" fw={600}>{row.name}</Text>
                        <Text size="xs" c="dimmed">
                          {row.count.toLocaleString()} / {row.mapCount.toLocaleString()} tracked maps
                          {' · '}{formatPercent(observedRatePercent(row.count, row.mapCount))}
                          {isGlobal && ` · ${row.sessionCount.toLocaleString()} ${row.sessionCount === 1 ? 'session' : 'sessions'}`}
                        </Text>
                      </Box>
                      {!isGlobal && (
                        <Group gap={4} wrap="nowrap">
                          <NumberInput
                            size="xs"
                            aria-label={`${row.name} anomaly count`}
                            value={row.count}
                            min={1}
                            step={1}
                            allowDecimal={false}
                            allowNegative={false}
                            thousandSeparator=","
                            style={{ width: 95 }}
                            onChange={(next) => {
                              if (validPositiveInteger(next)) {
                                setManualAtlasAnomalyCount(row.name, next);
                              }
                            }}
                          />
                          <Tooltip label={`Remove ${row.name}`}>
                            <ActionIcon
                              className="run-statistics-row-delete"
                              size="md"
                              variant="subtle"
                              aria-label={`Remove ${row.name}`}
                              onClick={() => setManualAtlasAnomalyCount(row.name, null)}
                            >
                              <IconTrash size={15} />
                            </ActionIcon>
                          </Tooltip>
                        </Group>
                      )}
                    </Group>
                  </Paper>
                ))}
              </Stack>
            ) : (
              <Text size="xs" c="dimmed" ta="center" py="md">
                {isGlobal ? 'No Atlas anomalies recorded across sessions.' : 'No Atlas anomalies recorded yet.'}
              </Text>
            )}
            </div>
            <TechnicalDetails
              attribution={anomalySetup}
              category="anomalies"
              hasObservedResult={anomalyRows.length > 0}
              isGlobal={isGlobal}
            >
            <SetupContextBlock
              attribution={anomalySetup}
              category="anomalies"
              hasObservedResult={anomalyRows.length > 0}
              isGlobal={isGlobal}
            />
            <Text className="run-statistics-subheading" size="xs" fw={700}>Model / normalization</Text>
            <Paper className="run-statistics-technical-panel" withBorder p="xs">
              <Text size="xs" c="dimmed">
                Each rate counts recorded anomalies across the tracked maps. It includes no adjustment for map modifiers or map investment.
              </Text>
            </Paper>
            <DataQualityBlock
              attribution={anomalySetup}
              category="anomalies"
              hasObservedResult={anomalyRows.length > 0}
              isGlobal={isGlobal}
            />
            </TechnicalDetails>
          </StatisticsSection>

          <StatisticsSection
            id="beasts"
            title="Beasts"
            description="Valuable beast gains observed in loot, with a separately labelled setup estimate."
            badge={(
              <Badge size="sm" variant="light" color="orange">
                {beastTotal.toLocaleString()} captured
              </Badge>
            )}
            opened={openSections.beasts}
            onToggle={toggleSection}
          >
            <div className="run-statistics-observed">
            <Text className="run-statistics-subheading" size="xs" fw={700} mb={4}>Observed</Text>
            {isGlobal && (
              <Paper className="run-statistics-observed-panel" withBorder p="xs" mb="xs">
                <Text size="xs" fw={600}>Combined observed gains</Text>
                <Text size="xs" c="dimmed">
                  {globalStatistics.beastSessionCount.toLocaleString()} snapshot
                  {globalStatistics.beastSessionCount === 1 ? ' session' : ' sessions'}
                  {' · '}{globalStatistics.beastMapCount.toLocaleString()} maps. Setup estimates stay in
                  Session view because Atlas and investment settings can differ between runs.
                </Text>
              </Paper>
            )}

            {beastGains.length > 0 ? (
              <Stack gap={6}>
                {beastGains.map((gain) => (
                  <Paper key={gain.name} withBorder p="xs">
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                      <Box style={{ minWidth: 0 }}>
                        <Text size="xs" fw={600} truncate>{gain.name}</Text>
                        <Text size="xs" c="dimmed">
                          {isGlobal
                            ? `${gain.gainedQuantity.toLocaleString()} combined positive net gain`
                            : `${gain.baselineQuantity.toLocaleString()} → ${gain.returnQuantity.toLocaleString()}`}
                          {beastMapCount > 0 && ` · ${formatDecimal(gain.gainedQuantity / beastMapCount)} captured/map`}
                        </Text>
                      </Box>
                      <Badge size="sm" variant="light" color="orange">
                        +{gain.gainedQuantity.toLocaleString()}
                      </Badge>
                    </Group>
                  </Paper>
                ))}
              </Stack>
            ) : (
              <Text size="xs" c="dimmed" ta="center" py="md">
                {hasLootSnapshots
                  ? 'No valuable beast quantity gains found.'
                  : isGlobal
                    ? 'No sessions have both Baseline and Return loot snapshots.'
                    : 'Import both Baseline and Return loot to derive beast gains.'}
              </Text>
            )}
            <Text size="xs" c="dimmed" mt="xs">
              Each run contributes only its positive Baseline-to-Return quantity delta; price changes
              and exclusions do not affect these totals.
            </Text>
            </div>

            <TechnicalDetails
              attribution={beastSetup}
              category="beasts"
              hasObservedResult={hasLootSnapshots}
              isGlobal={isGlobal}
            >
            <SetupContextBlock
              attribution={beastSetup}
              category="beasts"
              hasObservedResult={hasLootSnapshots}
              isGlobal={isGlobal}
            />
            <Text className="run-statistics-subheading" size="xs" fw={700}>Model / normalization</Text>
            {isGlobal ? (
              <Paper className="run-statistics-technical-panel" withBorder p="xs">
                <Text size="xs" c="dimmed">
                  No cross-session Bestiary model is calculated because each run can have a different
                  Atlas tree, map investment and capture multiplier.
                </Text>
              </Paper>
            ) : beastModel ? (
              <Paper className="run-statistics-technical-panel" withBorder p="xs">
                <Text size="xs" fw={600}>Bestiary model input</Text>
                <Text size="xs" c="dimmed">
                  {beastModel.herdCount} Herd · {beastModel.duplicatesCapturedBeasts ? 'Duplicating' : 'no Duplicating'}
                  {' · '}Einhar guaranteed by {beastModel.einharGuaranteedBy === 'atlas' ? 'Atlas chance' : 'Bestiary Scarab'}
                  {' · '}{formatDecimal(beastModel.expectedBaseRedRollsPerMap)} expected base red rolls/map
                  {' · '}×{formatDecimal(beastModel.capturedQuantityMultiplier)} capture quantity
                </Text>
                <Text size="xs" c="dimmed">
                  Estimated chance assumes independent red-beast rolls, retained captures, and enough
                  Menagerie capacity. Atlas rarity/classification bias remains un-reversed because exact
                  archetype weights are not published. This is model {beastSetupContext?.modelRevision},
                  not a directly observed per-map outcome.
                </Text>
                {beastGains.length > 0 && (
                  <Stack gap={4} mt="xs">
                    {beastGains.map((gain) => {
                      const estimate = estimateBestiaryEncounter(
                        gain.gainedQuantity,
                        mapCount,
                        beastModel,
                      );
                      return estimate ? (
                        <Text key={gain.name} size="xs" c="dimmed">
                          {gain.name}: {estimate.estimatedChancePerMapPct.toFixed(1)}% estimated chance/map
                          {' · '}{formatDecimal(estimate.estimatedBaseSightingsPerMap)} base sightings/map
                          {' · '}{formatDecimal(estimate.estimatedBaseSightings)} total
                          {estimate.saturated && ' · model saturated'}
                        </Text>
                      ) : null;
                    })}
                  </Stack>
                )}
              </Paper>
            ) : !manualStatistics.beastInfoDismissed ? (
              <Alert
                color="yellow"
                variant="light"
                withCloseButton
                closeButtonLabel="Dismiss Bestiary model information for this session"
                onClose={() => setBeastStatisticsInfoDismissed(true)}
              >
                <Text size="xs">
                  {beastSetup?.contexts.some(context => getManifest().leagueRules?.[context.leagueName]?.threadSlots)
                    ? 'Observed gains are available. Encounter estimates are unavailable for this league’s device and Atlas rules.'
                    : 'A setup estimate requires one attributed setup with Atlas stats and guaranteed Einhar from Atlas chance or a Bestiary Scarab.'}
                </Text>
              </Alert>
            ) : null}
            <DataQualityBlock
              attribution={beastSetup}
              category="beasts"
              hasObservedResult={hasLootSnapshots}
              isGlobal={isGlobal}
            />
            </TechnicalDetails>
          </StatisticsSection>

          <StatisticsSection
            id="mercenaries"
            title="Mercenaries"
            description="Record encounters for the Mercenary archetypes you track."
            badge={(
              <Badge size="sm" variant="light" color="blue" style={{ flexShrink: 0 }}>
                {formatMercenaryObservations(mercenaryTotal, mercenaryMapCount)}
              </Badge>
            )}
            opened={openSections.mercenaries}
            onToggle={toggleSection}
          >
            <div className="run-statistics-observed">
            <Text className="run-statistics-subheading" size="xs" fw={700} mb={4}>Observed</Text>
            {isGlobal && (
              <Paper className="run-statistics-observed-panel" withBorder p="xs" mb="xs">
                <Text size="xs" fw={600}>Combined tracked archetypes</Text>
                <Text size="xs" c="dimmed">
                  {globalStatistics.mercenarySessionCount.toLocaleString()} reporting
                  {globalStatistics.mercenarySessionCount === 1 ? ' session' : ' sessions'}
                  {' · '}{globalStatistics.mercenaryMapCount.toLocaleString()} tracked maps. Per-run Atlas
                  and map investment details stay in Session view.
                </Text>
              </Paper>
            )}

            {!isGlobal && (
              <Box
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(180px, 2fr) minmax(90px, 1fr) auto',
                  gap: 'var(--mantine-spacing-xs)',
                  alignItems: 'end',
                }}
              >
                <Select
                  size="xs"
                  label="Archetype"
                  placeholder="Search Mercenaries"
                  searchable
                  clearable
                  data={[...MERCENARY_ARCHETYPES]}
                  value={mercenaryArchetype}
                  onChange={setMercenaryArchetype}
                />
                <NumberInput
                  size="xs"
                  label="Count"
                  value={mercenaryAmount}
                  min={1}
                  step={1}
                  allowDecimal={false}
                  allowNegative={false}
                  thousandSeparator=","
                  onChange={setMercenaryAmount}
                />
                <Button
                  size="xs"
                  leftSection={<IconPlus size={14} />}
                  disabled={!canAddMercenary}
                  onClick={addMercenary}
                >
                  Add
                </Button>
              </Box>
            )}
            {mercenaryRows.length > 0 ? (
              <Stack gap={6}>
                {mercenaryRows.map((row) => {
                  const profile = mercenaryProfile(row.archetype);
                  const profileText = profile
                    ? `${profile.attributes.join(' / ')} · House ${profile.house}${profile.house === 'Bardiya' ? ' · no Atlas boost' : ''}`
                    : 'Target profile unavailable';
                  return (
                    <Paper key={row.archetype} withBorder p="xs">
                      <Group justify="space-between" wrap="wrap" gap="xs">
                        <Box style={{ flex: 1, minWidth: 220 }}>
                          <Text size="xs" fw={600}>{row.archetype}</Text>
                          <Text size="xs" c="dimmed">
                            {formatMercenaryObservations(row.count, row.mapCount)}
                            {' · '}{formatPercent(observedRatePercent(row.count, mercenaryTotal))} of tracked
                            {isGlobal && ` · ${row.sessionCount.toLocaleString()} ${row.sessionCount === 1 ? 'session' : 'sessions'}`}
                          </Text>
                          <Text size="xs" c="dimmed">{profileText}</Text>
                        </Box>
                        {!isGlobal && (
                          <Group gap={4} wrap="nowrap">
                            <NumberInput
                              size="xs"
                              aria-label={`${row.archetype} encounter count`}
                              value={row.count}
                              min={1}
                              step={1}
                              allowDecimal={false}
                              allowNegative={false}
                              thousandSeparator=","
                              style={{ width: 95 }}
                              onChange={(next) => {
                                if (validPositiveInteger(next)) {
                                  setManualMercenaryCount(row.archetype, next);
                                }
                              }}
                            />
                            <Tooltip label={`Remove ${row.archetype}`}>
                              <ActionIcon
                                className="run-statistics-row-delete"
                                size="md"
                                variant="subtle"
                                aria-label={`Remove ${row.archetype}`}
                                onClick={() => setManualMercenaryCount(row.archetype, null)}
                              >
                                <IconTrash size={15} />
                              </ActionIcon>
                            </Tooltip>
                          </Group>
                        )}
                      </Group>
                    </Paper>
                  );
                })}

              </Stack>
            ) : (
              <Text size="xs" c="dimmed" ta="center" py="md">
                {isGlobal
                  ? 'No Mercenary archetypes recorded across sessions.'
                  : 'No Mercenary encounters recorded yet.'}
              </Text>
            )}
            </div>
            <TechnicalDetails
              attribution={mercenarySetup}
              category="mercenaries"
              hasObservedResult={mercenaryRows.length > 0}
              isGlobal={isGlobal}
            >
            <SetupContextBlock
              attribution={mercenarySetup}
              category="mercenaries"
              hasObservedResult={mercenaryRows.length > 0}
              isGlobal={isGlobal}
            />
            <Text className="run-statistics-subheading" size="xs" fw={700}>Model / normalization</Text>
            {isGlobal ? (
              <Paper className="run-statistics-technical-panel" withBorder p="xs">
                <Text size="xs" c="dimmed">
                  Combined archetype rates are not normalized across different attribute suppression,
                  House bias, encounter chance or different map investments.
                </Text>
              </Paper>
            ) : mercenarySetupContext && mercenaryAtlasSetup ? (
              <Paper className="run-statistics-technical-panel" withBorder p="xs">
                <Text size="xs" fw={600}>Recorded Mercenary setup</Text>
                <Text size="xs" c="dimmed">
                  {mercenaryScarabSetup.infamy
                    ? `Trarthan Scarab of Infamy guarantees Infamous encounters and adds ${mercenaryScarabSetup.additionalWildMercenaries} Wild Mercenaries.`
                    : `Atlas Infamous modifier: +${mercenaryAtlasSetup.increasedInfamousChancePct}% increased (relative; base rate unknown).`}
                </Text>
                {mercenaryScarabSetup.infamy
                  && mercenaryAtlasSetup.increasedInfamousChancePct > 0 && (
                  <Text size="xs" c="dimmed">
                    The Atlas&apos;s +{mercenaryAtlasSetup.increasedInfamousChancePct}% relative modifier is
                    superseded by the recorded scarab guarantee.
                  </Text>
                )}
                <Text size="xs" c="dimmed">
                  {mercenaryScarabSetup.forcesEncounter
                    ? 'Trarthan Scarab guarantees a Mercenary encounter.'
                    : mercenaryAtlasSetup.additionalEncounterChancePct > 0
                      ? `Atlas grants +${mercenaryAtlasSetup.additionalEncounterChancePct}% encounter chance${mercenaryAtlasSetup.additionalEncounterChancePct >= 100 ? ' (guaranteed after the cap).' : ' (flat addition; base chance is not assumed).'}`
                      : 'No recorded encounter guarantee or additional Atlas encounter chance.'}
                </Text>
                {mercenaryRows.length > 0 && (
                  <Stack gap={4} mt="xs">
                    {mercenaryRows.map((row) => {
                      const targeting = deriveMercenaryTargetingImpact(
                        row.archetype,
                        mercenaryAtlasSetup,
                      );
                      return targeting ? (
                        <Box key={row.archetype}>
                          <Text size="xs" c="dimmed">{row.archetype}: {targeting.profile}</Text>
                          {targeting.penalties.length > 0 && (
                            <Text size="xs" c="red">
                              Recorded tree penalty: {targeting.penalties.join(', ')}
                            </Text>
                          )}
                        </Box>
                      ) : null;
                    })}
                  </Stack>
                )}
              </Paper>
            ) : (
              <Paper className="run-statistics-technical-panel" withBorder p="xs">
                <Text size="xs" c="dimmed">
                  Descriptive targeting requires one fully attributed setup with Path of Pathing stats.
                  Mixed, legacy, and unavailable setup evidence is not replaced by current settings.
                </Text>
              </Paper>
            )}
            <DataQualityBlock
              attribution={mercenarySetup}
              category="mercenaries"
              hasObservedResult={mercenaryRows.length > 0}
              isGlobal={isGlobal}
            />
            </TechnicalDetails>
          </StatisticsSection>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
};
