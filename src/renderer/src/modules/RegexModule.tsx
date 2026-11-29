import { isEightModCandidate } from '../utils/mapTypeDetection';
import { getManifest } from '../utils/gameData';
import {
  Text, Button, Group, Stack, Badge, ActionIcon,
  TextInput, Select, MultiSelect, Modal, CopyButton, Code, Divider, ScrollArea, Tooltip,
  NumberInput, Switch, Alert, Menu, SimpleGrid, UnstyledButton, SegmentedControl, Checkbox,
  Popover,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useState, useMemo, useEffect } from 'react';
import { useSessionKeys } from '../store/useSessionStore';
import { IconTrash, IconCopy, IconCheck, IconWand, IconX, IconExternalLink, IconStar, IconDeviceFloppy, IconChevronDown, IconPencil, IconSettings, IconSearch, IconInfoCircle } from '@tabler/icons-react';
import {
  generateRunRegex,
  generateSlamRegex,
  generateTradeRegex,
  mapDropAverages,
  tradeDropFloor,
  resolveTradeRegexExclusions,
  trimmedMean,
  sanitizeExclusionTerms,
  buildExclusionRegexBlock,
  buildExclusionRegexPattern,
  buildInclusionRegexBlock,
} from '../utils/priceUtils';
import { CURRENT_LEAGUE, currentLeagueSync, supportsEmpoweredMirage } from '../utils/league';
import { COLOR, FONT } from '../utils/uiTokens'
import { RegexLine } from '../components/ui/RegexLine'
import {
  buildBrickModCatalogues,
  filterBrickModSelectOptions,
  prioritizeActiveFamilyOptions,
  selectedBrickIds,
  selectedBrickIdsForContext,
  toggleBrickSelectionState,
  type BrickSelectionTarget,
  type BrickModCatalogueContext,
  type BrickModSelectOption,
  type BrickModSelectSource,
} from '../utils/brickModSelect';
import {
  formatRegexAverageSummary,
  isSlamUnavailableForSession,
} from '../utils/regexSessionPresentation';
import { normalizeBrickExclusionEntries } from '../../../shared/brickMods';

// Badge tooltips explaining how each generated regex is derived (Sad 2026-07-09).
const ATLAS_RUN_TOOLTIP = 'The Run filter uses pack size and currency floors. Recorded Atlas Drops, rarity and More Threads can add minimum requirements based on your session averages.';
const RUN_TOOLTIP = 'Run = maps ready to run: floors derived from your session averages — currency and pack (both required on high-currency sessions), plus quantity, rarity, and Scarabs riders at 60% of your averages.';
const SLAM_TOOLTIP = 'Slam = near-miss maps worth upgrading: 75% of your session\u2019s currency/pack averages, either one is enough. Quantity and rarity are ignored because a slam can still add them.';

type MapType = 'any' | 'regular' | '8mod' | 'nightmare' | 'originator';
type CorruptedFilter = 'any' | 'yes' | 'no';

const MAP_TYPE_OPTIONS: { value: MapType; label: string; description: string }[] = [
  { value: 'any',        label: 'Any',         description: 'No map type filter applied' },
  { value: 'regular',    label: 'Regular',      description: 'Non-corrupted maps, standard mod pool. Pseudo stats left at 0.' },
  { value: '8mod',       label: '8-mod',        description: 'Corrupted ordinary maps only; excludes Originator and Shaper/Elder influence. High IIQ/pack narrows to quality 8-mod maps.' },
  { value: 'nightmare',  label: 'Nightmare',    description: 'Exact Nightmare Map item type. Pseudo filters can narrow the results.' },
  { value: 'originator', label: 'Originator',   description: 'Has Originator\'s Memories implicit. Includes all variants.' },
];

const DELI_REWARD_OPTIONS = [
  { value: 'deli_currency',   label: 'Currency',         stashTerm: 'curr' },
  { value: 'deli_scarabs',    label: 'Scarabs',          stashTerm: 'scar' },
  { value: 'deli_fragments',  label: 'Fragments',        stashTerm: 'frag' },
  { value: 'deli_divcards',   label: 'Divination Cards', stashTerm: 'div' },
  { value: 'deli_maps',       label: 'Map Items',        stashTerm: 'map' },
  { value: 'deli_essences',   label: 'Essences',         stashTerm: 'ess' },
  { value: 'deli_unique',     label: 'Unique Items',     stashTerm: 'uniq' },
  { value: 'deli_expedition', label: 'Expedition Items', stashTerm: 'exp' },
  { value: 'deli_breach',     label: 'Breach Items',     stashTerm: 'brea' },
  { value: 'deli_delirium',   label: 'Delirium',         stashTerm: 'deli' },
  { value: 'deli_blight',     label: 'Blight Items',     stashTerm: 'blig' },
  { value: 'deli_abyss',      label: 'Abyss Items',      stashTerm: 'aby' },
  { value: 'deli_gems',       label: 'Gems',             stashTerm: 'gems' },
  { value: 'deli_fossils',    label: 'Fossils',          stashTerm: 'foss' },
  { value: 'deli_armour',     label: 'Armour',           stashTerm: 'armo' },
  { value: 'deli_weapons',    label: 'Weapons',          stashTerm: 'weap' },
  { value: 'deli_jewellery',  label: 'Jewellery',        stashTerm: 'jew' },
  { value: 'deli_incubators', label: 'Incubators',       stashTerm: 'incu' },
  { value: 'deli_labyrinth',  label: 'Labyrinth Items',  stashTerm: 'laby' },
  { value: 'deli_catalysts',  label: 'Catalysts',        stashTerm: 'cata' },
  { value: 'deli_talismans',  label: 'Talismans',        stashTerm: 'tali' },
] as const;

const DELI_REWARD_STASH_TERMS: ReadonlyMap<string, string> = new Map(
  DELI_REWARD_OPTIONS.map((option) => [option.value, option.stashTerm]),
);

const TAG_TO_MAP_TYPE: Record<string, MapType> = {
  regular: 'regular', originator: 'originator', nightmare: 'nightmare',
  '8mod': '8mod', 'empowered': 'any', 'empowered-originator': 'originator',
};

// Word-based fuzzy filter over the exact PoE Trade wording shown to the user.
const structuredExclusionCount = (entries: readonly string[]): number => {
  const normalized = normalizeBrickExclusionEntries(sanitizeExclusionTerms([...entries]));
  return normalized.selectedIds.length + normalized.customTerms.length;
};

const FullscreenBrickModList = ({
  label,
  options,
  excluded,
  included,
  allSelected,
  allMods,
  search,
  nightmare = false,
  onToggle,
}: {
  label: string;
  options: BrickModSelectOption[];
  excluded: string[];
  included: string[];
  allSelected: string[];
  allMods: BrickModSelectSource[];
  search: string;
  nightmare?: boolean;
  onToggle: (id: string, target: BrickSelectionTarget) => void;
}) => {
  const excludedSet = new Set(excluded);
  const includedSet = new Set(included);
  const activeFamilies = new Set(allMods
    .filter((mod) => mod.familyId && allSelected.includes(mod.id))
    .map((mod) => mod.familyId));
  const visibleOptions = prioritizeActiveFamilyOptions(
    filterBrickModSelectOptions(options, search),
    allMods,
    allSelected,
  );

  return (
    <Stack gap={5}>
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text size="sm" fw={600} style={{ color: nightmare ? COLOR.nightmare : COLOR.textDim }}>
          {label}
        </Text>
        <Text size="xs" c="dimmed">
          {excluded.length} excluded{included.length > 0 ? ` · ${included.length} included` : ''}
        </Text>
      </Group>
      <Stack gap={3}>
        {visibleOptions.map((option) => {
          const isExcluded = excludedSet.has(option.value);
          const isIncluded = includedSet.has(option.value);
          const checked = isExcluded || isIncluded;
          const related = !checked && !!option.familyId && activeFamilies.has(option.familyId);
          const outlineColor = nightmare ? COLOR.nightmare : COLOR.info;
          const stateColor = isIncluded ? 'var(--mantine-color-teal-6)' : outlineColor;
          const toggleInclusion = () => {
            if (option.inclusionEligible) onToggle(option.value, 'include');
          };
          return (
            <UnstyledButton
              key={option.value}
              aria-pressed={checked}
              aria-label={isIncluded
                ? `Remove ${option.label} inclusion`
                : isExcluded
                  ? `Remove ${option.label} exclusion`
                  : `Exclude ${option.label}${option.inclusionEligible ? '; use right click to include' : ''}`}
              title={option.inclusionEligible
                ? 'Left-click excludes · right-click includes'
                : 'Left-click excludes'}
              onClick={() => onToggle(option.value, 'exclude')}
              onContextMenu={(event) => {
                if (!option.inclusionEligible) return;
                event.preventDefault();
                toggleInclusion();
              }}
              onKeyDown={(event) => {
                if (!option.inclusionEligible) return;
                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                  event.preventDefault();
                  toggleInclusion();
                }
              }}
              style={{
                width: '100%',
                padding: '7px 9px',
                borderRadius: 5,
                border: `1px solid ${checked ? stateColor : COLOR.border}`,
                borderLeft: related && nightmare ? `2px solid ${outlineColor}` : undefined,
                borderRight: related && !nightmare ? `2px solid ${outlineColor}` : undefined,
                background: isIncluded
                  ? 'color-mix(in srgb, var(--mantine-color-teal-8) 18%, transparent)'
                  : checked ? COLOR.bgHover : COLOR.bgSunken,
                textAlign: 'left',
              }}
            >
              <Group gap={8} wrap="nowrap" align="flex-start">
                <Checkbox
                  checked={checked}
                  readOnly
                  tabIndex={-1}
                  size="sm"
                  color={isIncluded ? 'teal' : nightmare ? 'grape' : 'blue'}
                  style={{ pointerEvents: 'none', marginTop: 2, flexShrink: 0 }}
                />
                <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                  <Stack gap={0}>
                    {option.affixLines.map((line) => (
                      <Text key={line} size="sm"
                        style={{ color: nightmare ? COLOR.nightmare : COLOR.text }}>
                        {line}
                      </Text>
                    ))}
                  </Stack>
                  {(option.label !== option.tradeLabel || option.shared) && (
                    <Group gap={5} wrap="nowrap" justify="space-between">
                      <Group gap={5} wrap="nowrap" style={{ minWidth: 0 }}>
                        {option.shared && (
                          <Badge size="xs" color="gray" variant="outline">{option.familyId ? 'Shared' : 'Both pools'}</Badge>
                        )}
                        {option.label !== option.tradeLabel && (
                          <Text size="xs" c="dimmed">{option.label}</Text>
                        )}
                      </Group>
                      {related && (
                        <Badge size="xs" color={nightmare ? 'grape' : 'blue'} variant="light"
                          style={{ flexShrink: 0 }}
                          title="Related variant — select separately if you also want to exclude it">
                          Related
                        </Badge>
                      )}
                    </Group>
                  )}
                </Stack>
              </Group>
            </UnstyledButton>
          );
        })}
        {visibleOptions.length === 0 && (
          <Text size="sm" c="dimmed" py={8} ta="center">No matching mods</Text>
        )}
      </Stack>
    </Stack>
  );
};

// ─── From Session tab ─────────────────────────────────────────────────────────
// WP8: the generate/exclusions/trade content of the merged Regex panel. The
// internal RegexLine/CopyLine were replaced by the shared components/ui/RegexLine.

export const FromSessionTab = () => {
  const { settings, updateSetting,
    setDefaultPreset, clearModifierSelections,
    exclusionPresets, saveExclusionPreset, updateExclusionPreset,
    loadExclusionPreset, setExclusionPresetDefault, deleteExclusionPreset,
    maps, loadedStrategyInfo,
  } = useSessionKeys(
    'settings', 'updateSetting',
    'setDefaultPreset', 'clearModifierSelections',
    'exclusionPresets', 'saveExclusionPreset', 'updateExclusionPreset',
    'loadExclusionPreset', 'setExclusionPresetDefault', 'deleteExclusionPreset',
    'maps', 'loadedStrategyInfo',
  );

  const [tradeOpen,  { open: openTrade,  close: closeTrade  }] = useDisclosure(false);

  const [presetSaveOpen, setPresetSaveOpen] = useState(false); // "Save current as…" name dialog
  const [presetSaveName, setPresetSaveName] = useState('');
  const [presetMode, setPresetMode] = useState<'structured' | 'literal'>('structured');
  const [presetLiteralRegex, setPresetLiteralRegex] = useState('');
  const [presetEditId, setPresetEditId] = useState<string | null>(null);
  const [hoveredExclTrashId, setHoveredExclTrashId] = useState<string | null>(null); // preset delete red hover

  const [tradeMapType,      setTradeMapType]      = useState<MapType>('any');
  const tradeLeague = currentLeagueSync() ?? CURRENT_LEAGUE;
  const atlasDrops = getManifest().leagueRules?.[tradeLeague]?.atlasDrops;
  const empoweredAvailable = supportsEmpoweredMirage(tradeLeague);
  const [tradeEmpowered,    setTradeEmpowered]    = useState(false);
  const [tradeMinDelirious, setTradeMinDelirious] = useState(-1);
  const [tradeDeliRewards,  setTradeDeliRewards]  = useState<string[]>([]);
  const [tradeMinIIQ,       setTradeMinIIQ]       = useState(0);
  const [tradeMinIIR,       setTradeMinIIR]       = useState(0);
  const [tradeMinPack,      setTradeMinPack]       = useState(0);
  const [tradeMinCurrency,  setTradeMinCurrency]  = useState(0);
  const [tradeMinScarabs,   setTradeMinScarabs]   = useState(0);
  const [tradeMinMaps,      setTradeMinMaps]      = useState(0);
  const [tradeMinTier,      setTradeMinTier]      = useState(16);
  const [tradeCorrupted,    setTradeCorrupted]    = useState<CorruptedFilter>('any');
  const [tradeLoading,      setTradeLoading]      = useState(false);
  const [tradeError,        setTradeError]        = useState<string | null>(null);
  const [brickMods,         setBrickMods]         = useState<BrickModSelectSource[]>([]);
  const [brickModsError,    setBrickModsError]    = useState<string | null>(null);
  const [unavailableBricks, setUnavailableBricks] = useState<{ label: string; expectedCount: number; actualCount: number }[]>([]);
  const [brickSearch,       setBrickSearch]       = useState('');

  const exclusions = useMemo(
    () => settings.regexExclusions ?? [],
    [settings.regexExclusions],
  );
  const inclusions = useMemo(
    () => settings.regexInclusions ?? [],
    [settings.regexInclusions],
  );
  const selectedCatalogueIds = useMemo(() => selectedBrickIds(exclusions), [exclusions]);
  const includedCatalogueIds = useMemo(() => selectedBrickIds(inclusions), [inclusions]);
  const allSelectedCatalogueIds = useMemo(
    () => [...new Set([...selectedCatalogueIds, ...includedCatalogueIds])],
    [selectedCatalogueIds, includedCatalogueIds],
  );
  const selectedCatalogueMods = useMemo(
    () => selectedCatalogueIds.flatMap((id) => {
      const mod = brickMods.find((candidate) => candidate.id === id);
      return mod ? [mod] : [];
    }),
    [selectedCatalogueIds, brickMods],
  );
  const includedCatalogueMods = useMemo(
    () => includedCatalogueIds.flatMap((id) => {
      const mod = brickMods.find((candidate) => candidate.id === id);
      return mod ? [mod] : [];
    }),
    [includedCatalogueIds, brickMods],
  );
  const tradeBrickExcl = useMemo(
    () => selectedCatalogueMods.map((mod) => mod.id),
    [selectedCatalogueMods],
  );
  const tradeBrickIncl = useMemo(
    () => includedCatalogueMods.map((mod) => mod.id),
    [includedCatalogueMods],
  );
  const exclusionPattern = useMemo(() => buildExclusionRegexPattern(exclusions), [exclusions]);
  const exclusionBlock = exclusionPattern ? `"!${exclusionPattern}"` : '';
  const inclusionBlock = useMemo(() => buildInclusionRegexBlock(inclusions), [inclusions]);
  const modifierBlock = [exclusionBlock, inclusionBlock].filter(Boolean).join(' ');
  const customExclusions = useMemo(() => normalizeBrickExclusionEntries(
    sanitizeExclusionTerms([...exclusions]),
  ).customTerms, [exclusions]);

  const removeExclusion = (term: string) =>
    updateSetting('regexExclusions', exclusions.filter((e) => e !== term));

  const slamUnavailable = isSlamUnavailableForSession(maps);

  useEffect(() => {
    try {
      const fn = window.api?.getBrickMods;
      if (typeof fn === 'function') {
        fn()
          .then((result) => {
            setBrickMods(result.mods);
            setUnavailableBricks(result.unavailable);
            setBrickModsError(result.error);
          })
          .catch(() => setBrickModsError('PoE Trade exclusions failed to load'));
      }
    } catch { setBrickModsError('PoE Trade exclusions failed to load'); }
  }, []);

  const generatedRegex = useMemo(() => {
    if (maps.length === 0) return null;
    const drops = mapDropAverages(maps);
    const avg = {
      avgQuant:   drops.atlasCount ? drops.atlas : drops.quantity,
      avgPack:    trimmedMean(maps.map((m) => m.packSize)),
      avgCurr:    trimmedMean(maps.map((m) => m.moreCurrency)),
      avgRarity:  trimmedMean(maps.map((m) => m.rarity)),
      atlasDrops: drops.atlasCount > 0,
      avgThreads: drops.threadCount ? drops.threads : undefined,
      avgScarabs: trimmedMean(maps.map((m) => m.moreScarabs)),
    };
    return {
      run:  generateRunRegex(avg, exclusions, inclusions),
      slam: slamUnavailable ? null : generateSlamRegex(avg, exclusions, inclusions),
      avg, drops, n: maps.length,
    };
  }, [maps, exclusions, inclusions, slamUnavailable]);

  const brickModCatalogues = useMemo(() => buildBrickModCatalogues(brickMods), [brickMods]);
  const excludedIdsOf = (context: BrickModCatalogueContext) =>
    selectedBrickIdsForContext(brickMods, exclusions, context);
  const includedIdsOf = (context: BrickModCatalogueContext) =>
    selectedBrickIdsForContext(brickMods, inclusions, context);
  const toggleSelectedMod = (id: string, target: BrickSelectionTarget = 'exclude') => {
    const next = toggleBrickSelectionState(brickMods, exclusions, inclusions, id, target);
    updateSetting('regexExclusions', next.exclusions);
    updateSetting('regexInclusions', next.inclusions);
  };
  const doPresetSave = () => {
    const name = presetSaveName.trim();
    const literal = presetLiteralRegex.trim();
    if (!name || (presetMode === 'literal' && !literal)) return;
    if (presetEditId) updateExclusionPreset(presetEditId, name, presetMode === 'literal' ? literal : undefined);
    else saveExclusionPreset(name, presetMode === 'literal' ? literal : undefined);
    setPresetSaveName('');
    setPresetLiteralRegex('');
    setPresetMode('structured');
    setPresetEditId(null);
    setPresetSaveOpen(false);
  };

  const closePresetEditor = () => {
    setPresetSaveOpen(false);
    setPresetSaveName('');
    setPresetLiteralRegex('');
    setPresetMode('structured');
    setPresetEditId(null);
  };

  const openPresetEditor = (preset?: (typeof exclusionPresets)[number]) => {
    setPresetEditId(preset?.id ?? null);
    setPresetSaveName(preset?.name ?? '');
    setPresetMode(preset?.kind === 'literal' ? 'literal' : 'structured');
    setPresetLiteralRegex(preset?.literalRegex ?? '');
    setPresetSaveOpen(true);
  };

  useEffect(() => {
    const src = generatedRegex ?? (loadedStrategyInfo && loadedStrategyInfo.kind !== 'setup' ? {
      avg: {
        avgQuant:  loadedStrategyInfo.avgQuant,
        avgRarity: loadedStrategyInfo.avgRarity,
        avgPack:   loadedStrategyInfo.avgPack,
        avgCurr:   loadedStrategyInfo.avgCurr,
      }
    } : null);
    if (src) {
      setTradeMinIIQ(tradeDropFloor(!!atlasDrops, generatedRegex?.drops, src.avg.avgQuant));
      setTradeMinIIR(Math.floor(src.avg.avgRarity / 10) * 10);
      setTradeMinPack(Math.floor(src.avg.avgPack  / 10) * 10);
      const avgCurr = src.avg.avgCurr;
      setTradeMinCurrency(avgCurr > 0 ? Math.floor(avgCurr / 10) * 10 : 0);
      setTradeMinScarabs(0); setTradeMinMaps(0);
    } else {
      setTradeMinIIQ(0);
      setTradeMinIIR(0);
      setTradeMinPack(0);
      setTradeMinCurrency(0);
      setTradeMinScarabs(0);
      setTradeMinMaps(0);
    }
    // Map type from parsed maps
    if (maps.length > 0) {
      const hasOrig  = maps.some((m) => m.isOriginator);
      const hasEmp   = maps.some((m) => m.isEmpoweredMirage);
      const hasNight = maps.some((m) => m.isNightmare);
      const hasCorr  = maps.some(isEightModCandidate);
      if (hasOrig)        { setTradeMapType('originator'); setTradeEmpowered(hasEmp); }
      else if (hasNight)  { setTradeMapType('nightmare');  setTradeEmpowered(false); }
      else if (hasCorr)   { setTradeMapType('8mod');       setTradeEmpowered(hasEmp); }
      else                { setTradeMapType('regular');    setTradeEmpowered(false); }
    } else if (loadedStrategyInfo?.mapType) {
      // Map type from loaded strategy
      const mt = TAG_TO_MAP_TYPE[loadedStrategyInfo.mapType] ?? 'any';
      setTradeMapType(mt);
      setTradeEmpowered(loadedStrategyInfo.mapType.includes('empowered'));
    } else {
      setTradeMapType('any');
      setTradeEmpowered(false);
    }
    setTradeCorrupted('any');
    setTradeMinTier(16);
    setTradeError(null);
  }, [atlasDrops, generatedRegex, loadedStrategyInfo, maps]);

  const handleOpenTradeModal = () => {
    setTradeError(null);
    openTrade();
  };

  const handleSearch = async () => {
    const league = tradeLeague;
    setTradeLoading(true); setTradeError(null);
    try {
      const result = await window.api.searchMapsOnTrade({
        league, minIIQ: tradeMinIIQ, minIIR: tradeMinIIR, minPack: tradeMinPack,
        minCurrency: tradeMinCurrency, minScarabs: tradeMinScarabs, minMaps: tradeMinMaps,
        minTier: tradeMinTier, corruptedFilter: tradeCorrupted,
        mapType: tradeMapType, empowered: empoweredAvailable && tradeEmpowered,
        minDelirious: tradeMinDelirious, deliRewardTypes: tradeDeliRewards,
        brickExclusions: tradeBrickExcl,
        brickInclusions: tradeBrickIncl,
      });
      if (result.url) { window.open(result.url, '_blank'); }
      else setTradeError(result.error ?? 'Failed to create trade search');
    } catch (err: any) { setTradeError(err.message ?? 'IPC error'); }
    finally { setTradeLoading(false); }
  };

  const selectedMapTypeInfo = MAP_TYPE_OPTIONS.find((o) => o.value === tradeMapType);
  const tradeRegex = generateTradeRegex(
    resolveTradeRegexExclusions(tradeBrickExcl, brickMods, exclusions),
    inclusions,
    tradeMinIIQ,
    tradeMinPack,
    tradeMinCurrency,
    tradeMinIIR,
    tradeMinDelirious,
    tradeDeliRewards.flatMap((key) => {
      const term = atlasDrops && key === 'deli_scarabs' ? 'thread' : DELI_REWARD_STASH_TERMS.get(key);
      return term ? [term] : [];
    }),
    tradeMinScarabs,
    tradeMinMaps,
    atlasDrops,
  );
  return (
    <div className="regex-tab-workspace regex-from-session">
      {/* ── Trade search modal ── */}
      <Modal opened={tradeOpen} onClose={closeTrade} title="PoE Trade Map Search" size="md"
        scrollAreaComponent={ScrollArea.Autosize}>
        <Stack gap="sm">
          <Group gap={5} wrap="wrap">
            <Text size="xs" c="dimmed">Any non-unique maps</Text>
            <Text size="xs" c="dimmed">·</Text>
            <Text size="xs" c="green" fw={600}>Instant Buyout</Text>
          </Group>

          <Stack gap={4}>
            <Text size="xs" fw={600}>Map type</Text>
            <Select size="xs"
              data={MAP_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              value={tradeMapType}
              onChange={(v) => {
                const t = (v ?? 'any') as MapType;
                setTradeMapType(t);
                if (!atlasDrops && (t === 'regular' || t === '8mod')) {
                  setTradeMinCurrency(0); setTradeMinScarabs(0); setTradeMinMaps(0);
                }
              }} />
            {selectedMapTypeInfo && (
              <Text size="xs" c="dimmed" style={{ fontSize: FONT.small }}>{atlasDrops && tradeMapType === '8mod' ? 'At least eight affixes. Corruption can be filtered separately.' : atlasDrops && tradeMapType === 'regular' ? 'Regular map pool. Corruption can be filtered separately.' : selectedMapTypeInfo.description}</Text>
            )}
            <Group gap="xs" grow>
              <NumberInput size="xs" label="Min Tier" min={0} max={16} step={1}
                value={tradeMinTier} onChange={(v) => setTradeMinTier(Number(v) || 0)} />
              <Select size="xs" label="Corrupted"
                data={[
                  { value: 'any', label: 'Any (map type decides)' },
                  { value: 'yes', label: 'Corrupted only' },
                  { value: 'no',  label: 'Not corrupted' },
                ]}
                value={tradeCorrupted} onChange={(v) => setTradeCorrupted((v ?? 'any') as CorruptedFilter)} />
            </Group>
          </Stack>

          {empoweredAvailable && (
            <Group justify="space-between" align="center">
              <Stack gap={0}>
                <Text size="xs" fw={600}>Empowered Mirage enchant</Text>
                <Text size="xs" c="dimmed" style={{ fontSize: FONT.small }}>Require Empowered Mirage enchant</Text>
              </Stack>
              <Switch size="sm" checked={tradeEmpowered}
                onChange={(e) => setTradeEmpowered(e.currentTarget.checked)} />
            </Group>
          )}

          <Stack gap={4}>
            <Divider label="Delirium" labelPosition="left" />
            <Group gap="md" grow>
              <Select size="xs" label="Delirium state"
                searchable data={atlasDrops ? [{ value: '-1', label: 'Any (no filter)' }, { value: '0', label: 'None' },
                  ...Array.from({ length: 100 }, (_, i) => ({ value: String(i + 1), label: 'Exactly ' + (i + 1) + '%' }))] : [
                  { value: '-1',  label: 'Any (no filter)' },
                  { value: '0',   label: 'None (exclude Delirious maps)' },
                  { value: '20',  label: 'Exactly 20% (1 orb)' },
                  { value: '40',  label: 'Exactly 40% (2 orbs)' },
                  { value: '60',  label: 'Exactly 60% (3 orbs)' },
                  { value: '80',  label: 'Exactly 80% (4 orbs)' },
                  { value: '100', label: 'Exactly 100% (5 orbs)' },
                ]}
                value={String(tradeMinDelirious)}
                onChange={(v) => {
                  const next = Number(v ?? '-1');
                  setTradeMinDelirious(next);
                  if (next === 0) setTradeDeliRewards([]);
                }} />
              <MultiSelect size="xs" label="Reward types (match any)" placeholder="Any reward"
                clearable searchable
                disabled={tradeMinDelirious === 0}
                data={atlasDrops ? DELI_REWARD_OPTIONS.filter(option => option.value !== 'deli_fragments').map(option => option.value === 'deli_scarabs' ? { ...option, label: 'Threads' } : option) : DELI_REWARD_OPTIONS}
                value={tradeDeliRewards} onChange={setTradeDeliRewards} maxDropdownHeight={200}
                styles={{
                  section: { alignItems: 'flex-start', paddingTop: 5 },
                }} />
            </Group>
          </Stack>

          <Divider label="Map filters" labelPosition="left" />
          <Group gap="xs" grow>
            <NumberInput size="xs" label={atlasDrops ? "Min Atlas Drops" : "Min IIQ"} min={0} max={300} step={10}
              value={tradeMinIIQ} onChange={(v) => setTradeMinIIQ(Number(v) || 0)} suffix="%" />
            <NumberInput size="xs" label="Min IIR" min={0} max={300} step={10}
              value={tradeMinIIR} onChange={(v) => setTradeMinIIR(Number(v) || 0)} suffix="%" />
            <NumberInput size="xs" label="Min Pack" min={0} max={200} step={10}
              value={tradeMinPack} onChange={(v) => setTradeMinPack(Number(v) || 0)} suffix="%" />
          </Group>

          <Divider label="Pseudo stat filters" labelPosition="left" />
          <Text size="xs" c="dimmed" style={{ fontSize: FONT.small }}>
            {!atlasDrops && (tradeMapType === 'regular' || tradeMapType === '8mod')
              ? 'Regular and 8-mod maps have no uber pseudo stats — keep these at 0.'
              : tradeMapType === 'nightmare'
                ? 'Optional for Nightmare maps: these combine chisel quality + explicit mods.'
                : 'These combine chisel quality + explicit mods.'}
          </Text>
          <Group gap="xs" grow>
            <NumberInput size="xs" label="Min Currency" min={0} step={10}
              disabled={!atlasDrops && (tradeMapType === 'regular' || tradeMapType === '8mod')}
              value={tradeMinCurrency} onChange={(v) => setTradeMinCurrency(Number(v) || 0)} suffix="%" />
            <NumberInput size="xs" label={atlasDrops ? "Min More Threads" : "Min Scarabs"} min={0} step={10}
              disabled={!atlasDrops && (tradeMapType === 'regular' || tradeMapType === '8mod')}
              value={tradeMinScarabs} onChange={(v) => setTradeMinScarabs(Number(v) || 0)} suffix="%" />
            <NumberInput size="xs" label="Min Maps" min={0} step={10}
              disabled={!atlasDrops && (tradeMapType === 'regular' || tradeMapType === '8mod')}
              value={tradeMinMaps} onChange={(v) => setTradeMinMaps(Number(v) || 0)} suffix="%" />
          </Group>

          <Group justify="space-between" gap="xs" wrap="nowrap" align="center"
            style={{ minWidth: 0 }}>
            <Divider label="Modifier filters" labelPosition="left"
              style={{ flex: 1, minWidth: 0 }} />
            <Group gap={5} wrap="nowrap" style={{ flexShrink: 0 }}>
              <Badge size="xs" variant="outline" color="gray">
                {selectedCatalogueMods.length} excluded · {includedCatalogueMods.length} included
              </Badge>
              <Tooltip label="Approximate stash regex length from the current Trade settings" withArrow>
                <Badge size="xs" variant="light"
                  color={tradeRegex.length > 250 ? 'red' : tradeRegex.length > 220 ? 'yellow' : 'green'}>
                  Regex {tradeRegex.length} / 250
                </Badge>
              </Tooltip>
            </Group>
          </Group>
          <Text size="xs" c="dimmed" style={{ fontSize: FONT.small }}>
            Read-only from Modifier filters &amp; presets. Exclusions use one NOT group;
            inclusions use AND for one target and Count ≥ 1 for several.
          </Text>
          <Text size="xs" c="dimmed" style={{ fontSize: FONT.small }}>
            Copy Regex mirrors the six numeric minimums, Delirium, and modifier filters.
            Map type, tier, Corrupted, and Empowered remain Trade-only filters.
          </Text>
          {brickModsError && (
            <Alert color="orange" variant="light" p="xs">
              <Text size="xs">{brickModsError} — restart the app to retry. Existing stash modifier terms still work.</Text>
            </Alert>
          )}
          {unavailableBricks.length > 0 && (
            <Alert color="orange" variant="light" p="xs">
              <Text size="xs">
                {unavailableBricks.length} modifier{unavailableBricks.length === 1 ? '' : 's'} unavailable because the current PoE Trade definitions did not match exactly: {unavailableBricks.map((brick) => `${brick.label} (expected ${brick.expectedCount}, found ${brick.actualCount})`).join(', ')}.
              </Text>
            </Alert>
          )}
          {selectedCatalogueMods.length > 0 ? (
            <Group gap={5} wrap="wrap" style={{ minWidth: 0 }}>
              {selectedCatalogueMods.map((mod) => (
                <Tooltip key={mod.id} label={(mod.affixLines ?? mod.tradeTexts).join(' · ')} withArrow>
                  <Badge size="xs" variant="light"
                    color={mod.category === 'nightmare' ? 'grape' : 'gray'}>
                    {mod.label}
                  </Badge>
                </Tooltip>
              ))}
            </Group>
          ) : (
            <Text size="xs" c="dimmed" fs="italic">
              No resolved modifier exclusions apply to this search.
            </Text>
          )}
          {includedCatalogueMods.length > 0 && (
            <Group gap={5} wrap="wrap" style={{ minWidth: 0 }}>
              {includedCatalogueMods.map((mod) => (
                <Tooltip key={mod.id} label={(mod.affixLines ?? mod.tradeTexts).join(' · ')} withArrow>
                  <Badge size="xs" variant="light" color="teal">
                    Include · {mod.label}
                  </Badge>
                </Tooltip>
              ))}
            </Group>
          )}

          {tradeError && <Text size="xs" c="red">{tradeError}</Text>}

          <Group gap={8}>
            <Button color="orange" loading={tradeLoading}
              leftSection={<IconExternalLink size={13} />} onClick={handleSearch} style={{ flex: 1 }}>
              Search on PoE Trade
            </Button>
            {tradeRegex && (
              <CopyButton value={tradeRegex} timeout={2000}>
                {({ copied, copy }) => (
                  <Tooltip label={tradeRegex.length > 250 ? 'Regex exceeds the 250-character stash limit' : copied ? 'Copied!' : 'Copy seller-stash regex from the supported controls'} withArrow>
                    <Button variant={copied ? 'light' : 'default'} color={copied ? 'teal' : undefined}
                      disabled={tradeRegex.length > 250} onClick={copy}
                      style={{ minWidth: 110 }}
                      leftSection={copied ? <IconCheck size={13} /> : <IconCopy size={13} />}>
                      {copied ? 'Copied' : 'Copy Regex'}
                    </Button>
                  </Tooltip>
                )}
              </CopyButton>
            )}
          </Group>
        </Stack>
      </Modal>

      {/* Named structured-exclusion and literal-regex preset editor. */}
      <Modal opened={presetSaveOpen} onClose={closePresetEditor}
        title={presetEditId ? 'Edit Regex Preset' : 'Create Regex Preset'} size="sm">
        <Stack gap="sm">
          <TextInput label="Name" placeholder="e.g. Originator maps" autoFocus
            value={presetSaveName} onChange={(e) => setPresetSaveName(e.currentTarget.value)}
            onKeyDown={(e) => e.key === 'Enter' && doPresetSave()} />
          <SegmentedControl fullWidth size="xs" value={presetMode}
            onChange={(value) => setPresetMode(value as 'structured' | 'literal')}
            data={[
              { value: 'structured', label: 'Current modifiers' },
              { value: 'literal', label: 'Complete regex' },
            ]} />
          {presetMode === 'structured' ? (
            <>
              <Text size="xs" c="dimmed">
                Dynamic preset: stores the selected exclusions and inclusions. Session thresholds are regenerated from the current maps.
              </Text>
              <Code style={{ fontSize: FONT.label, wordBreak: 'break-all', color: COLOR.textFaint }}>
                {modifierBlock || '(no modifier filters selected)'}
              </Code>
            </>
          ) : (
            <>
              <Text size="xs" c="dimmed">
                Literal preset: copies this complete regex exactly. It is never combined with generated thresholds or modifier filters.
              </Text>
              <TextInput label="Complete regex" placeholder='"!non-c|te of" "ack.*..."'
                value={presetLiteralRegex}
                onChange={(event) => setPresetLiteralRegex(event.currentTarget.value)}
                styles={{ input: { fontFamily: 'monospace', fontSize: FONT.small } }} />
            </>
          )}
          <Button onClick={doPresetSave}
            disabled={!presetSaveName.trim() || (presetMode === 'literal' && !presetLiteralRegex.trim()) || (presetMode === 'structured' && !modifierBlock)}>
            {presetEditId ? 'Save changes' : 'Create preset'}
          </Button>
        </Stack>
      </Modal>

      <ScrollArea className="regex-tab-scroll">
        <Stack className="regex-tab-content" gap="xs">

          {/* ── OUTPUT FIRST (Sad 2026-07-11): the generated/loaded regex +
              copy/save/Open Trade actions are what the tab exists for, so they
              stay pinned at the top; growing Brick Exclusions config can no
              longer push them out of view. ── */}

          {/* ── Generated from session ── */}
          {generatedRegex && (
            <Stack className="regex-session-output" gap="xs" p="xs">
              <Group gap="xs">
                <IconWand size={12} color={COLOR.accentStrong} />
                <Text className="regex-output-source" size="xs" fw={700}>Generated from {generatedRegex.n} maps (trimmed avg)</Text>
              </Group>
              <Text size="xs" c="dimmed">
                {formatRegexAverageSummary(generatedRegex.avg)}
              </Text>
              <Stack gap={4}>
                <RegexLine value={generatedRegex.run} badge="Run" badgeColor="green" badgeTooltip={generatedRegex.avg.atlasDrops ? ATLAS_RUN_TOOLTIP : RUN_TOOLTIP} charLimit={250} />
                {generatedRegex.slam ? (
                  <RegexLine value={generatedRegex.slam} badge="Slam" badgeColor="orange" badgeTooltip={SLAM_TOOLTIP} charLimit={250} />
                ) : (
                  <Text size="xs" c="dimmed" fs="italic">
                    No Slam regex generated — all captured maps are corrupted or Nightmare maps, so an Exalted Orb cannot add a modifier.
                  </Text>
                )}
              </Stack>
              <Group className="regex-output-actions" gap={4}>
                <CopyButton value={generatedRegex.run} timeout={2000}>
                  {({ copied, copy }) => (
                    <Button size="xs" variant="default" onClick={copy} disabled={generatedRegex.run.length > 250}
                      leftSection={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}>
                      {copied ? 'Copied' : 'Copy Regex'}
                    </Button>
                  )}
                </CopyButton>
                <Button size="xs" variant="light" color="orange" loading={tradeLoading}
                  leftSection={<IconExternalLink size={12} />} onClick={handleSearch}>
                  Search Trade
                </Button>
                <Button size="xs" variant="default" leftSection={<IconSettings size={12} />}
                  onClick={handleOpenTradeModal}>
                  Trade settings
                </Button>
              </Group>
            </Stack>
          )}

          {/* ── Loaded from strategy ── */}
          {!generatedRegex && loadedStrategyInfo && (() => {
            const run = applyUserExclusionsToRegex(
              loadedStrategyInfo.runRegex,
              exclusions,
              inclusions,
            );
            const neutralSlam = loadedStrategyInfo.slamRegex
              || (loadedStrategyInfo.kind === 'setup' || loadedStrategyInfo.mapType === '8mod'
                ? null
                : generateSlamRegex({
                  avgQuant: loadedStrategyInfo.avgQuant,
                  avgRarity: loadedStrategyInfo.avgRarity,
                  avgPack: loadedStrategyInfo.avgPack,
                  avgCurr: loadedStrategyInfo.avgCurr,
                  avgScarabs: 0,
                }, []));
            const slam = neutralSlam
              ? applyUserExclusionsToRegex(neutralSlam, exclusions, inclusions)
              : null;
            return (
              <Stack className="regex-session-output" gap="xs" p="xs">
                <Group gap="xs">
                  <IconWand size={12} color={COLOR.accentStrong} />
                  <Text className="regex-output-source" size="xs" fw={700}>From {loadedStrategyInfo.authorName}{loadedStrategyInfo.kind === 'setup' ? ' · Setup only' : ` · ${loadedStrategyInfo.mapCount} maps`}</Text>
                  {loadedStrategyInfo.mapType && (
                    <Badge size="xs" color="gray" variant="outline">{loadedStrategyInfo.mapType}</Badge>
                  )}
                </Group>
                {loadedStrategyInfo.kind !== 'setup' && <Text size="xs" c="dimmed">
                  {formatRegexAverageSummary(loadedStrategyInfo)}
                </Text>}
                <Stack gap={4}>
                  <RegexLine value={run} badge="Run" badgeColor="green" badgeTooltip={RUN_TOOLTIP} charLimit={250} />
                  {slam && <RegexLine value={slam} badge="Slam" badgeColor="orange" badgeTooltip={SLAM_TOOLTIP} charLimit={250} />}
                </Stack>
                {modifierBlock
                  ? <Text size="xs" c="dimmed" style={{ fontSize: FONT.label }}>Your modifier filters are applied. Click Set Default to make these persistent.</Text>
                  : <Text size="xs" c="orange" style={{ fontSize: FONT.label }}>No modifier filters set — set a default preset or pick mods below.</Text>
                }
                <Group className="regex-output-actions" gap={4}>
                  <CopyButton value={run} timeout={2000}>
                    {({ copied, copy }) => (
                      <Button size="xs" variant="default" onClick={copy} disabled={run.length > 250}
                        leftSection={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}>
                        {copied ? 'Copied' : 'Copy Regex'}
                      </Button>
                    )}
                  </CopyButton>
                  <Button size="xs" variant="light" color="orange" loading={tradeLoading}
                    leftSection={<IconExternalLink size={12} />} onClick={handleSearch}>
                    Search Trade
                  </Button>
                  <Button size="xs" variant="default" leftSection={<IconSettings size={12} />}
                    onClick={handleOpenTradeModal}>
                    Trade settings
                  </Button>
                </Group>
              </Stack>
            );
          })()}

          {/* session-16: Open Trade lives with the regex boxes above when one is
              showing; this standalone fallback only renders when neither is. */}
          {!generatedRegex && !loadedStrategyInfo && (
            <Stack className="regex-empty-output" gap="xs" align="center">
              <IconWand size={20} />
              <div>
                <Text size="sm" fw={700} ta="center">No session regex yet</Text>
                <Text size="xs" c="dimmed" ta="center">
                  Capture maps or load a strategy to generate Run and Slam thresholds.
                </Text>
              </div>
              <Group className="regex-output-actions" gap={4} justify="center">
                <Button size="xs" variant="light" color="orange" loading={tradeLoading}
                  leftSection={<IconExternalLink size={12} />} onClick={handleSearch}>
                  Search Trade
                </Button>
                <Button size="xs" variant="default" leftSection={<IconSettings size={12} />}
                  onClick={handleOpenTradeModal}>
                  Trade settings
                </Button>
              </Group>
            </Stack>
          )}

          {/* ── Modifier filters ── */}
          <Stack className="regex-exclusions-panel" gap="xs" p="xs">
            <Group justify="space-between">
              <Stack gap={2} align="flex-start">
                <Popover width={410} position="bottom-start" shadow="md" withArrow>
                  <Popover.Target>
                    <UnstyledButton className="regex-catalogue-help">
                      <IconInfoCircle size={14} />
                      <span>How this works</span>
                    </UnstyledButton>
                  </Popover.Target>
                  <Popover.Dropdown>
                    <Stack gap="xs">
                      <div>
                        <Text size="sm" fw={700}>Exclude or include map modifiers</Text>
                        <Text size="xs" c="dimmed">
                          <strong>Left-click</strong> excludes a modifier. <strong>Right-click</strong> includes an eligible farming target. Included rows are teal.
                          Summary pills keep exclusions on the left and inclusions anchored on the
                          right, where additional inclusions grow inward and wrap.
                        </Text>
                      </div>
                      <Divider />
                      <div>
                        <Text size="sm" fw={700}>Shared means related, not automatically selected</Text>
                        <Text size="xs" c="dimmed">
                          Every row targets the shown mechanic and numeric range. When PoE reuses one stat line across affixes, that shared reach is intentional; selecting a Shared row pins its family to the top and marks unchecked counterparts Related.
                        </Text>
                      </div>
                      <Text size="xs">
                        Regular modifiers can still roll on Nightmare and Originator maps. Nightmare Thorns combines the separate Regular Physical and Elemental rows; Protected similarly combines Regular Armoured and Resistant.
                      </Text>
                      <Text size="xs" c="dimmed">
                        PoE Trade receives exact stat IDs and numeric bounds. One inclusion is required;
                        several inclusions use Count ≥ 1, matching the stash regex&apos;s match-any clause.
                        Copy Modifiers enforces the 250-character limit.
                      </Text>
                      <Text size="xs" c="dimmed">
                        Presets can store these dynamic modifier filters or a complete literal regex. Literal presets are copied exactly and never mixed with generated output.
                      </Text>
                    </Stack>
                  </Popover.Dropdown>
                </Popover>
                <Text size="xs" fw={700}>Modifier filters &amp; presets</Text>
              </Stack>
              <Group gap={4}>
                <CopyButton value={modifierBlock} timeout={2000}>
                  {({ copied, copy }) => (
                    <Button size="xs" variant="default" disabled={!modifierBlock || modifierBlock.length > 250} onClick={copy}
                      leftSection={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}>
                      {copied ? 'Copied' : 'Copy modifiers'}
                    </Button>
                  )}
                </CopyButton>
                <Menu shadow="md" width={300} position="bottom-end">
                <Menu.Target>
                  <Button size="xs" variant="default" rightSection={<IconChevronDown size={10} />}>Presets</Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconDeviceFloppy size={13} />}
                    onClick={() => openPresetEditor()}>
                    Create preset…
                  </Menu.Item>
                  <Menu.Item leftSection={<IconStar size={13} />} disabled={!modifierBlock}
                    onClick={setDefaultPreset}>
                    <Tooltip label="Auto-applied whenever you load a strategy" withArrow position="left">
                      <Text size="xs">Set current as default</Text>
                    </Tooltip>
                  </Menu.Item>
                  {exclusionPresets.length > 0 && (
                    <>
                      <Menu.Divider />
                      <Menu.Label>Load preset</Menu.Label>
                      {exclusionPresets.map((p) => (
                        <Menu.Item key={p.id}
                          rightSection={
                            <Group gap={2} wrap="nowrap">
                              {p.kind !== 'literal' && (
                                <ActionIcon size="sm" variant="subtle" aria-label={`Set ${p.name} as default`}
                                  onClick={(e) => { e.stopPropagation(); setExclusionPresetDefault(p.id); }}>
                                  <IconStar size={13} />
                                </ActionIcon>
                              )}
                              <ActionIcon size="sm" variant="subtle" aria-label={`Edit preset ${p.name}`}
                                onClick={(e) => { e.stopPropagation(); openPresetEditor(p); }}>
                                <IconPencil size={13} />
                              </ActionIcon>
                              <ActionIcon size="sm" variant="subtle" aria-label={`Delete preset ${p.name}`}
                                onMouseEnter={() => setHoveredExclTrashId(p.id)}
                                onMouseLeave={() => setHoveredExclTrashId(null)}
                                style={{ color: hoveredExclTrashId === p.id ? 'var(--mantine-color-red-4)' : 'var(--mantine-color-dimmed)' }}
                                onClick={(e) => { e.stopPropagation(); setHoveredExclTrashId(null); deleteExclusionPreset(p.id); }}>
                                <IconTrash size={13} />
                              </ActionIcon>
                            </Group>
                          }
                          onClick={() => {
                            if (p.kind === 'literal' && p.literalRegex) navigator.clipboard.writeText(p.literalRegex);
                            else loadExclusionPreset(p.id);
                          }}>
                          <Tooltip label={p.kind === 'literal'
                            ? p.literalRegex
                            : [buildExclusionRegexBlock(p.terms), buildInclusionRegexBlock(p.inclusions ?? [])]
                              .filter(Boolean).join(' ')} withArrow position="left">
                            <Text size="xs" lineClamp={1}>
                              {p.name} · {p.kind === 'literal'
                                ? 'copy complete regex'
                                : `${structuredExclusionCount(p.terms)} excluded · ${(p.inclusions ?? []).length} included`}
                            </Text>
                          </Tooltip>
                        </Menu.Item>
                      ))}
                    </>
                  )}
                </Menu.Dropdown>
                </Menu>
              </Group>
            </Group>

            <div className="regex-exclusions-summary"
              data-empty={!modifierBlock ? 'true' : undefined}>
              {(selectedCatalogueMods.length > 0 || customExclusions.length > 0) && (
                <Group className="regex-exclusion-chips" gap={4} wrap="wrap">
                  {selectedCatalogueMods.map((mod) => (
                    <Tooltip key={mod.id}
                      label={(mod.affixLines ?? mod.tradeTexts).join(' · ')} withArrow>
                      <Badge size="sm"
                        color={mod.category === 'nightmare' ? 'grape' : 'gray'} variant="light"
                        rightSection={
                          <ActionIcon size={12} variant="transparent"
                            color={mod.category === 'nightmare' ? 'grape' : 'gray'}
                            aria-label={`Remove ${mod.label} exclusion`}
                            onClick={() => toggleSelectedMod(mod.id)} style={{ marginLeft: 2 }}>
                            <IconX size={10} />
                          </ActionIcon>
                        }
                        style={{ paddingRight: 2 }}>
                        {mod.summaryLabel ?? mod.label}
                      </Badge>
                    </Tooltip>
                  ))}
                  {customExclusions.map((term) => (
                    <Badge key={term} size="sm" color="yellow" variant="light"
                      rightSection={
                        <ActionIcon size={12} variant="transparent" color="yellow"
                          onClick={() => removeExclusion(term)} style={{ marginLeft: 2 }}>
                          <IconX size={10} />
                        </ActionIcon>
                      }
                      style={{ paddingRight: 2 }}>
                      !{term}
                    </Badge>
                  ))}
                </Group>
              )}
              {(exclusions.length > 0 || inclusions.length > 0) && (
                <Group className="regex-inclusion-chips" gap={4} wrap="wrap">
                  {includedCatalogueMods.map((mod) => (
                    <Tooltip key={mod.id}
                      label={(mod.affixLines ?? mod.tradeTexts).join(' · ')} withArrow>
                      <Badge size="sm" color="teal" variant="light"
                        rightSection={
                          <ActionIcon size={12} variant="transparent" color="teal"
                            aria-label={`Remove ${mod.label} inclusion`}
                            onClick={() => toggleSelectedMod(mod.id, 'include')}
                            style={{ marginLeft: 2 }}>
                            <IconX size={10} />
                          </ActionIcon>
                        }
                        style={{ paddingRight: 2 }}>
                        Include · {mod.summaryLabel ?? mod.label}
                      </Badge>
                    </Tooltip>
                  ))}
                  <Button type="button" size="compact-xs" variant="default" onClick={clearModifierSelections}>
                    Clear all
                  </Button>
                </Group>
              )}
              <Text component="div" className="regex-exclusions-exact" size="xs" c="dimmed"
                style={{ fontSize: FONT.small }}>
                Modifier regex: <Code style={{ fontSize: FONT.small }}>
                  {modifierBlock || '(no modifier filters)'}
                </Code>
                {modifierBlock && (
                  <Badge size="xs" ml={5}
                    color={modifierBlock.length > 250 ? 'red' : modifierBlock.length > 220 ? 'yellow' : 'green'}
                    variant="light">
                    {modifierBlock.length} / 250
                  </Badge>
                )}
              </Text>
            </div>

            {brickMods.length > 0 && (
              /* Persistent catalogues keep the complete mod pools visible and
                 searchable without opening a separate scrolling menu. */
              <Stack gap="xs">
                <Stack gap={3}>
                  <TextInput
                    className="regex-catalogue-search"
                    size="sm"
                    aria-label="Search regular and Nightmare modifier catalogues"
                    placeholder="Search regular and Nightmare mods…"
                    leftSection={<IconSearch size={14} />}
                    value={brickSearch}
                    onChange={(event) => setBrickSearch(event.currentTarget.value)}
                    rightSection={brickSearch ? (
                      <ActionIcon size="sm" variant="subtle" color="gray"
                        aria-label="Clear modifier search" onClick={() => setBrickSearch('')}>
                        <IconX size={13} />
                      </ActionIcon>
                    ) : undefined}
                  />
                  <Text size="xs" c="dimmed">
                    <strong>Left-click</strong> excludes. <strong>Right-click</strong> includes an eligible farming target.
                    Both pools means one selection applies in either column. Related variants can be selected separately.
                  </Text>
                </Stack>
                <SimpleGrid className="regex-exclusion-catalogues" cols={2} spacing="md">
                  <FullscreenBrickModList
                    label="Regular / shared mods"
                    options={brickModCatalogues.regular}
                    excluded={excludedIdsOf('regular')}
                    included={includedIdsOf('regular')}
                    allSelected={allSelectedCatalogueIds}
                    allMods={brickMods}
                    search={brickSearch}
                    onToggle={toggleSelectedMod}
                  />
                  <FullscreenBrickModList
                    label="Nightmare mods"
                    options={brickModCatalogues.nightmare}
                    excluded={excludedIdsOf('nightmare')}
                    included={includedIdsOf('nightmare')}
                    allSelected={allSelectedCatalogueIds}
                    allMods={brickMods}
                    search={brickSearch}
                    nightmare
                    onToggle={toggleSelectedMod}
                  />
                </SimpleGrid>
              </Stack>
            )}

          </Stack>

        </Stack>
      </ScrollArea>
    </div>
  );
};

export function applyUserExclusionsToRegex(
  regex: string,
  exclusions: string[],
  inclusions: string[] = [],
): string {
  if (!regex) return regex;
  const exclusionBlock = buildExclusionRegexBlock(exclusions);
  const inclusionBlock = buildInclusionRegexBlock(inclusions);
  // Strip ALL leading exclusion blocks (handles malformed double-quoted cases like "!"!nsta|eche"")
  const stripped = regex.replace(/^("![^"]*"|"!"[^"]*""?)\s*/g, '').trim();
  return [exclusionBlock, inclusionBlock, stripped].filter(Boolean).join(' ');
}
