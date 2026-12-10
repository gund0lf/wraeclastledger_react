import { chiselInvestment } from '../utils/chiselInvestment';
import { IconAlertTriangle, IconChevronRight } from '@tabler/icons-react';
import { DeviceInvestmentInputs } from '../components/DeviceInvestmentInputs';
import { DeliriumSpendInputs } from '../components/DeliriumSpendInputs';
import {
  Anchor, Card, Text, NumberInput, Divider, Group, Stack,
  Select, Button, Modal, SimpleGrid, Autocomplete, Badge,
  ActionIcon, TextInput, Menu, Alert, Tooltip,
} from '@mantine/core';
import { useDisclosure, useElementSize } from '@mantine/hooks';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSessionKeys, useSessionStore, type SessionState } from '../store/useSessionStore';
import { useSessionInputDraft } from '../components/useSessionInputDraft';
import {
  shouldShowMechanicInput, selectableAstrolabeList,
  selectableChiselList, selectableDeliriumOrbList, selectableScarabOptions,
  getManifest, preserveHistoricalSelection,
} from '../utils/gameData';
import { parsePriceEntry, parsePriceInput } from '../utils/priceUtils';
import type { RollingPriceKey } from '../utils/rollingPurchase';
import { computeCosts, deliriumSessionCost } from '../utils/profit';
import { investmentCompleteness, type InvestmentSectionStatus } from '../utils/investmentCompleteness';
import {
  nextAstrolabeSelection,
  nextChiselSelection,
  nextDeliriumSelection,
  nextScarabSelection,
} from '../utils/investmentSetup';
import { fcSep } from '../utils/parseDiscordExport';
import { LeagueScheduleNotice } from '../components/LeagueScheduleNotice';
import { KNOWN_LEAGUES, orderedLeagueOptions, confirmedLeagueSync, fetchSelectableLeagues, currentLeagueSync, mapDisplayLeague } from '../utils/league';
import { useLeagueSchedule } from '../utils/leagueSchedule';
import { deliriumOrbRule, paidDeliriumOrbLimit } from '../../../shared/deliriumOrbs';
import { isCrossLeagueSession, isLiveSessionLeagueMismatch } from '../utils/historicalSession';
import { chiselItemName, deliOrbItemName } from '../utils/itemIcons';
import { PoeItemIcon } from '../components/ui/PoeItemIcon';
import { SectionLabel } from '../components/ui/SectionLabel';
import { IconTrash, IconDeviceFloppy, IconChevronDown, IconRefresh, IconX, IconSettings, IconLock } from '@tabler/icons-react';
import { CollapsibleSection } from '../components/ui/CollapsibleSection';
import { COLOR, FONT } from '../utils/uiTokens'
import { MAP_DEVICE_SLOT_COUNT } from '../../../shared/mapDevice';
import { usePanelMaximized } from '../layout/panelLayoutContext';
import './InvestmentModule.css';

const AdvSection = ({ title, status, children, check }: {
  check?: boolean;
  title: string; status: InvestmentSectionStatus; children: React.ReactNode;
}) => (
  <CollapsibleSection
    title={title}
    variant="group"
    status={check && status !== 'incomplete' ? 'empty' : status}
     right={check ? <Group gap={5} c={COLOR.warning}><IconAlertTriangle size={14}/><Text size="xs" fw={600}>Check selection</Text></Group> : undefined}
    className="investment-advanced-section"
    headerClassName="investment-advanced-section-header"
    contentClassName="investment-advanced-section-content"
  >
    {children}
  </CollapsibleSection>
);

const withNoneOption = (
  options: { value: string; label: string }[],
): { value: string; label: string }[] => (
  options.some((option) => option.value === '')
    ? options
    : [{ value: '', label: '— None —' }, ...options]
);

const InvestmentMetric = ({
  label,
  children,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
}) => (
  <div className="investment-summary-tile">
    <SectionLabel className="investment-summary-label">{label}</SectionLabel>
    {children}
  </div>
);

const PriceInput = ({
  label, description, selectValue, onChange, divinePrice, placeholder = '0', style, size = 'xs',
  previewWidth = 52, compactSpacing = false, freeKey, rollingKey, quantity, showUnitCost = false,
}: {
  label?: string; description?: string; selectValue: (state: SessionState) => number;
  divinePrice: number;
  placeholder?: string; style?: React.CSSProperties; size?: 'xs' | 'sm';
  previewWidth?: number; compactSpacing?: boolean; freeKey?: string; quantity?: number;
  showUnitCost?: boolean;
} & ({ rollingKey: RollingPriceKey; onChange?: never } | { rollingKey?: never; onChange: (v: number) => void })) => {
  const savedTotal = useSessionStore(selectValue);
  const storedPrice = (state: SessionState) => {
    const unitPrice = rollingKey && state.settings.rollingUnitPrices?.[rollingKey];
    if (unitPrice !== undefined) return 'x' + unitPrice;
    const price = selectValue(state);
    const key = rollingKey ?? freeKey;
    return price > 0 || key && state.settings.freeInvestmentPrices?.includes(key) ? String(price) : '';
  };
  const { raw, isEditing, change, commit, cancel } = useSessionInputDraft(
    storedPrice,
    value => {
      if (rollingKey) {
        useSessionStore.getState().setRollingPrice(rollingKey, value);
        return;
      }
      onChange(Number(value));
      if (!freeKey) return;
      const state = useSessionStore.getState();
      const free = new Set(state.settings.freeInvestmentPrices);
      if (value === '0') free.add(freeKey); else free.delete(freeKey);
      state.updateSetting('freeInvestmentPrices', [...free]);
    },
    text => {
      if (!text.trim()) return '';
      const entry = parsePriceEntry(text, divinePrice, quantity);
      if (!entry) return storedPrice(useSessionStore.getState());
      return entry.unitPrice === undefined ? String(entry.total) : 'x' + entry.unitPrice;
    },
  );
  const savedUnitPrice = !isEditing && rollingKey && raw.startsWith('x');
  const display = savedUnitPrice ? String(savedTotal) : raw;
  const previewTotal = parsePriceInput(display, divinePrice, quantity);
  const divPreview = (() => {
    const n = previewTotal;
    if (n === null) return null;
    if (/^[x*]/i.test(display.trim())) return `= ${n.toLocaleString('en-US')}c`;
    if (/d$/i.test(raw.trim())) return null;
    return n > 0 && divinePrice > 0 ? `≈${(n / divinePrice).toFixed(2)}d` : null;
  })();
  return (<>
    <TextInput label={label} description={description} placeholder={placeholder} value={display}
      error={!divinePrice && /d$/i.test(raw.trim()) ? 'Divine price unavailable. Enter chaos or choose your league manually in Investment.' : undefined}
      onChange={(e) => change(e.currentTarget.value)}
      onBlur={commit} onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit();
        if (showUnitCost && e.key === 'Escape' && !e.nativeEvent.isComposing && raw !== storedPrice(useSessionStore.getState())) {
          e.stopPropagation();
          cancel();
        }
      }}
      rightSection={divPreview ? <Text size="xs" c="dimmed">{divPreview}</Text> : undefined}
      rightSectionWidth={divPreview ? previewWidth : 0}
      classNames={compactSpacing ? {
        input: 'investment-price-input-compact-input',
        section: 'investment-price-input-compact-section',
      } : undefined}
      style={style} size={size} />
    {showUnitCost && quantity !== undefined && quantity > 0 && previewTotal !== null && previewTotal > 0 && (
      <Text size="xs" c="dimmed" style={{ gridColumn: 3 }}>→ {(previewTotal / quantity).toFixed(2)}c each</Text>
    )}
  </>);
};

const GemNameInput = () => {
  const update = useSessionStore((state) => state.updateAdvSetting);
  const { raw, change, commit } = useSessionInputDraft(
    (state) => state.settings.advGemName,
    (value) => update('advGemName', value), (text) => text,
  );
  return <TextInput
    label="Gem name (for auto-exclusion)"
    description="Partial match: 'Empower' will exclude all 'Empower Support' entries from CSV"
    placeholder="e.g. Empower Support"
    value={raw} onChange={(e) => change(e.currentTarget.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit(); }}
    size="xs"
    leftSection={raw ? <PoeItemIcon name={raw} size={16} category="gem" gemPreview /> : undefined}
  />;
};

const ScarabNameInput = ({ index, size }: { index: number; size: 'xs' | 'sm' }) => {
  const { updateScarab, clearScarab } = useSessionKeys('updateScarab', 'clearScarab');
  const name = useSessionStore((state) => state.settings.scarabs[index].name);
  const cost = useSessionStore((state) => state.settings.scarabs[index].cost);
  const { raw, change, commit } = useSessionInputDraft(
    (state) => state.settings.scarabs[index].name,
    (value) => {
      const next = nextScarabSelection({ name, cost }, value);
      updateScarab(index, 'name', next.name);
      if (next.cost !== cost) updateScarab(index, 'cost', next.cost);
    },
    (text) => text,
  );
  const options = selectableScarabOptions();
  const submitted = useRef<string | null>(null);
  return <Autocomplete
    placeholder={`Scarab ${index + 1}`} value={raw}
    onChange={(text) => {
      // Mantine calls onOptionSubmit(value), then onChange(display label).
      // Store the canonical name, never a decorated availability label.
      const selected = submitted.current;
      submitted.current = null;
      change(selected ?? text);
      if (selected !== null) commit();
    }}
    data={options} size={size} style={{ flex: 1, minWidth: 0 }}
    onBlur={commit}
    onOptionSubmit={(value) => { submitted.current = value; }}
    onKeyDown={(e) => {
      // Mantine handles Enter on a highlighted option after this callback.
      if (e.key === 'Enter' && !e.nativeEvent.isComposing &&
          !e.currentTarget.getAttribute('aria-activedescendant')) commit();
    }}
    leftSection={name ? <PoeItemIcon name={name} size={size === 'sm' ? 18 : 16} category="scarab" /> : undefined}
    rightSection={raw || name
      ? <ActionIcon size="xs" variant="transparent" c="dimmed" aria-label={`Clear scarab ${index + 1}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { change(''); clearScarab(index); }}>
          <IconX size={10} />
        </ActionIcon>
      : undefined}
    rightSectionPointerEvents={raw || name ? 'all' : 'none'}
  />;
};

export const InvestmentModule = ({ embedded = false }: { embedded?: boolean } = {}) => {
  const panelIsMaximized = usePanelMaximized('investment');
  const isMaximized = !embedded && panelIsMaximized;
  const { ref: panelRef, width: panelWidth } = useElementSize();
  const compactPanel = panelWidth > 0 && panelWidth < 310;
  const {
    maps, settings, updateSetting, updateAdvSetting, updateScarab, initDivinePrice,
    setDivinePriceManual, leagueOverride, setLeagueOverride, assignMissingSessionLeague,
    scarabPresets, saveScarabPreset, loadScarabPreset, deleteScarabPreset, sessionLifecycle, sessionNonce,
  } = useSessionKeys(
    'maps', 'settings', 'updateSetting', 'updateAdvSetting', 'updateScarab', 'initDivinePrice',
    'setDivinePriceManual', 'leagueOverride', 'setLeagueOverride', 'assignMissingSessionLeague',
    'scarabPresets', 'saveScarabPreset', 'loadScarabPreset', 'deleteScarabPreset', 'sessionLifecycle', 'sessionNonce',
  );
  const projection = useMemo(() => chiselInvestment(settings, maps), [maps, settings]);
   const counts = projection.detected;
   const warning = maps.length >= 10 ? projection.warning : null;
  const unreadable = maps.length-counts.reduce((sum,row)=>sum+row.maps,0);
  const legacy = projection.legacy && settings.leagueName === 'Covens' && !!settings.chiselType &&
     maps.length > 0 && (counts.length !== 1 || counts[0].name !== settings.chiselType || unreadable > 0);
  const [unreadableCharge,setUnreadableCharge]=useState(0);
  const [review,setReview] = useState(false);
  const detected = counts.map(c=>({...c,price:c.name===settings.chiselType ? settings.chiselPrice : null}));
  const revised = detected.map(row=>({...row,maps:row.maps+(row.name===settings.chiselType?unreadableCharge:0)}));
  if(unreadableCharge>0 && !revised.some(row=>row.name===settings.chiselType))
    revised.push({name:settings.chiselType,maps:unreadableCharge,price:settings.chiselPrice});
  const reviewedRows = revised.map(r => ({...r, manual: r.name === settings.chiselType && unreadableCharge > 0}));
   const revisedCost=computeCosts({...settings,chiselRows:reviewedRows},maps.length,maps).bookedItemCosts.chisel_chaos;
  const mixed = projection.legacy ? undefined : projection.rows;
  const saveRows = (rows:NonNullable<typeof mixed>)=>updateSetting('chiselRows',rows);
  const [advOpen, { open: openAdv, close: closeAdv }] = useDisclosure(false);
  const [presetSaveOpen, setPresetSaveOpen] = useState(false); // scarab preset "Save current as…" dialog
  const [presetSaveName, setPresetSaveName] = useState('');
  const [fetchingPrice, setFetchingPrice] = useState(false);
  const [failedQuote, setFailedQuote] = useState<{ nonce: number; override: string | null; reason: 'unavailable' | 'unconfirmed'; automatic?: boolean }>();
  const failedRefresh = failedQuote?.nonce === sessionNonce && failedQuote.override === leagueOverride
    && (!failedQuote.automatic || !settings.divinePrice);
  const [confirmedActiveLeague, setConfirmedActiveLeague] = useState<string | null>(() => confirmedLeagueSync());
  const [hoveredReset, setHoveredReset] = useState(false); // reset-costs icon red hover (Sessions pattern)
  const [hoveredPresetTrashId, setHoveredPresetTrashId] = useState<string | null>(null); // preset delete red hover
  // League-override dropdown (rollover D4/D5). Options start with the curated
  // KNOWN_LEAGUES and are replaced by the poe.ninja index list on first
  // dropdown open (one attempt per mount; fetchSelectableLeagues falls back to
  // KNOWN_LEAGUES with a loud console.warn if the endpoint fails).
  const [leagueList, setLeagueList] = useState<string[]>(KNOWN_LEAGUES);
  const [leagueListRequested, setLeagueListRequested] = useState(false);
  const [pendingSessionLeague, setPendingSessionLeague] = useState<string | null>(null);
  const loadLeagueOptions = async () => {
    if (leagueListRequested) return;
    setLeagueListRequested(true);
    setLeagueList(await fetchSelectableLeagues());
  };
  const historical = sessionLifecycle === 'historical';
  useLeagueSchedule();
  const deviceLeague = mapDisplayLeague(settings.leagueName, sessionLifecycle, maps.length);
  const deviceRules = getManifest().leagueRules?.[deviceLeague];
  const leagueOptions = useMemo(() => {
    const names = orderedLeagueOptions([...leagueList, leagueOverride, settings.leagueName]);
    return [
      {
        value: '',
        label: historical
          ? 'Unassigned session'
          : (!leagueOverride && settings.leagueName ? `Auto: ${settings.leagueName}` : 'Auto-detect'),
      },
      ...names.map((n) => ({ value: n, label: n })),
    ];
  }, [historical, leagueList, leagueOverride, settings.leagueName]);
  const leagueSelectValue = historical
    ? settings.leagueName
    : (leagueOverride ?? '');
  const handleLeagueChange = (value: string | null): void => {
    const next = value || null;
    if (!historical) {
      setLeagueOverride(next);
      return;
    }
    if (!settings.leagueName.trim() && next) setPendingSessionLeague(next);
  };

  const divinePrice = settings.divinePrice;
  const deliriumOrbOptions = withNoneOption(preserveHistoricalSelection(
    selectableDeliriumOrbList(), settings.advDeliOrbType,
  ));
  const astrolabeOptions = withNoneOption(preserveHistoricalSelection(
    selectableAstrolabeList(), settings.advAstrolabeType,
  ));
  const chiselOptions = withNoneOption(preserveHistoricalSelection(
    selectableChiselList(), settings.chiselType,
  )).map(option => option.value ? { ...option, label: option.value } : option);

  // All cost math lives in utils/profit.ts (WP1). The session total is derived
  // LIVE from settings + map count — the stored settings.rollingCostPerMap was
  // stale (froze at the map count of the last Advanced Costs edit) and is
  // removed in store migration v16.
  const mapCount = maps.length || 1;
  const costs = computeCosts(settings, mapCount, maps);
  const completeness = investmentCompleteness(settings, maps);
  const { hasPreservation, oneTimeScarabs, rollingSessionTotal } = costs;
  const isSplit         = settings.advSplitPrice > 0;
  // ALL-IN cost per map: total investment (incl. one-time scarabs and session
  // costs) spread over parsed maps — badge x maps always equals the Dashboard's
  // Investment figure. One definition, no gaps.
  const totalPerMapFull = costs.totalInvest / mapCount;
  const sessionOrbMode = settings.deliriumOrbSpend !== undefined || (
    !settings.advDeliOrbType && !settings.advDeliOrbQtyPerMap && !settings.advDeliOrbPriceEach
    && deliriumOrbRule(historical ? settings.leagueName : deviceLeague, getManifest()) === 'reforge');
  const deliTotal = deliriumSessionCost(settings, maps.length);
  const deliPerMap = sessionOrbMode && !maps.length ? 0 : deliTotal / mapCount;
  const astrolabeTotal  = settings.advAstrolabeType
    ? settings.advAstrolabePrice * settings.advAstrolabeCount
    : 0;
  // Mechanic gate (rollover §5.3): if 3.29 removes astrolabes, hide the NEW-input
  // section — UNLESS this session already has astrolabe data, so an in-progress
  // session is never disrupted mid-edit (read-time visibility, non-destructive).
  const astrolabeHasData = !!settings.advAstrolabeType || settings.advAstrolabeCount > 0 || settings.advAstrolabePrice > 0;
  const showAstrolabe   = shouldShowMechanicInput('astrolabe', astrolabeHasData);
  // 3.29 removed both map-splitting methods. New sessions no longer offer the
  // input, but historical sessions with a recorded split cost retain it.
  const showSplit       = shouldShowMechanicInput('split', isSplit);
  const gemBuyTotal     = settings.advGemCount * settings.advGemBuyPrice;
  const gemSellTotal    = settings.advGemCount * settings.advGemSellPrice;
  const gemNetPL        = gemSellTotal - gemBuyTotal;

  // Seed each new session's independent price snapshot.
  useEffect(() => {
    if (sessionLifecycle !== 'live') return;
    let active = true;
    void initDivinePrice().then((reason) => {
      if (!active) return;
      if (reason) setFailedQuote({ nonce: sessionNonce, override: leagueOverride, reason, automatic: true });
      setConfirmedActiveLeague(confirmedLeagueSync());
    });
    return () => { active = false; };
  }, [sessionLifecycle, leagueOverride, sessionNonce, initDivinePrice]);

  // Manual refresh button: bypasses the cooldown via { force: true }, since
  // an explicit user action shouldn't be silently skipped.
  // Phase 1.5 (2026-07-11): on a LOADED saved session this becomes an
  // explicit, confirmed "reprice" action (the store guard blocks everything
  // else). The old pre-zeroing of divinePrice is GONE — fetch-first, a
  // failed fetch must never destroy a valid price.
  const [repriceConfirmOpen, setRepriceConfirmOpen] = useState(false);
  const handleFetchPrice = async () => {
    if (historical) { setRepriceConfirmOpen(true); return; }
    setFetchingPrice(true);
    const result = await initDivinePrice({ force: true });
    setFailedQuote(result ? { nonce: sessionNonce, override: leagueOverride, reason: result } : undefined);
    setConfirmedActiveLeague(confirmedLeagueSync());
    setFetchingPrice(false);
  };
  const confirmReprice = async () => {
    setRepriceConfirmOpen(false);
    setFetchingPrice(true);
    const result = await initDivinePrice({ force: true, repriceLoaded: true });
    setFailedQuote(result ? { nonce: sessionNonce, override: leagueOverride, reason: result } : undefined);
    setFetchingPrice(false);
  };
  // Cross-league loaded session (e.g. an Ancestors session opened under
  // 3.29): show the previous-league context. The price guard above is stricter
  // (any loaded session); this copy only flags the league mismatch case.
  const crossLeague = isCrossLeagueSession(sessionLifecycle, settings.leagueName);
  const liveLeagueMismatch = isLiveSessionLeagueMismatch(sessionLifecycle, settings.leagueName);
  // Keep the historical-session status inside the existing price label. A
  // standalone badge costs a whole row in short stacked FlexLayout panels.
  const historicalDivinePriceLabel = settings.leagueName
    ? `${settings.leagueName} Divine Price`
    : 'Previous-league Divine Price';
  const compactHistoricalDivinePriceLabel = settings.leagueName
    ? `${settings.leagueName} Divine`
    : 'Previous-league Divine';
  const historicalPriceTooltip = `Previous-league session — divine price, league and atlas points are frozen. Automatic refreshes never touch it. Start a new session to track ${currentLeagueSync() ?? 'the current league'}.`;

  const doPresetSave = () => {
    const name = presetSaveName.trim();
    if (!name) return;
    saveScarabPreset(name);
    setPresetSaveName('');
    setPresetSaveOpen(false);
  };
  return (
    <>
      <Modal opened={advOpen} onClose={closeAdv} title="Advanced Costs" size="md"
        styles={{ body: { maxHeight: '78vh', overflowY: 'auto' } }}>
        <Stack gap={4} pb="md">
          <Alert color="blue" variant="light" p="xs">
            <Text size="xs">Use <Text span c="yellow">.7d</Text> for divine prices. Click a section to expand. Session costs update live.</Text>
          </Alert>
          <AdvSection title="Base Map Cost" status={completeness.sections.baseMap}>
            <PriceInput selectValue={(state) => state.settings.baseMapCost} onChange={(v) => updateSetting('baseMapCost', v)} divinePrice={divinePrice} placeholder="e.g. 900c" />
          </AdvSection>
          <AdvSection title="Chisel" status={completeness.sections.chisel} check={!!warning}>{legacy && <Group><Button size="xs" variant="subtle" onClick={()=>{setUnreadableCharge(unreadable);setReview(true)}}>Review parsed maps</Button>
      {review && <><Text size="xs">Booked chisel cost {computeCosts(settings,maps.length,maps).bookedItemCosts.chisel_chaos}c → {revisedCost}c{revised.some(r=>r.price===null)?" before unpriced chisels":""}.</Text>
      {!!unreadable && <NumberInput label="Unreadable maps to charge at the saved price" min={0} max={unreadable} value={unreadableCharge} onChange={v=>setUnreadableCharge(Math.min(unreadable,Math.max(0,Number(v)||0)))}/>}
      <Button size="xs" onClick={()=>{saveRows(reviewedRows);setReview(false)}}>Apply revised counts</Button><Button size="xs" variant="default" onClick={()=>setReview(false)}>Keep as is</Button></>}</Group>}
      {mixed ? <Stack gap="xs" className="investment-chisel-rows">{mixed.map((r,i)=><div key={i} className="investment-chisel-row">
        <Select label="Type" size="xs" searchable data={chiselOptions.filter(option => option.value && !mixed.some((other,j)=> j!==i && other.name===option.value))}
          leftSection={r.name ? <PoeItemIcon name={chiselItemName(r.name)} size={16} category="chisel"/> : undefined} value={r.name} onChange={v=>v&&saveRows(mixed.map((n,j)=>j===i?{name:v,maps:0,price:null}:n))}/>
        <NumberInput size="xs" label="Maps charged" allowDecimal={false} min={0} value={r.maps} onChange={v=>saveRows(mixed.map((n,j)=>j===i?{...n,maps:Number(v),manual:true}:n))}/>
        <NumberInput label="Price per map" size="xs" hideControls min={0} suffix="c"
          rightSection={r.price != null && divinePrice > 0 ? <Text size="xs" c="dimmed">≈{(r.price/divinePrice).toFixed(2)}d</Text> : undefined}
          rightSectionWidth={60} rightSectionPointerEvents="none" value={r.price ?? ''}
          onChange={v=>saveRows(mixed.map((n,j)=>j===i?{...n,price:v===''?null:Number(v)}:n))}/>
       {(!r.name || !counts.some(k=>k.name===r.name)) && <ActionIcon className="investment-chisel-remove" aria-label={'Remove '+(r.name || 'unused')+' chisel'} size={20} variant="subtle" color="gray" onClick={()=>saveRows(mixed.filter((_,j)=>j!==i))}><IconX size={13}/></ActionIcon>}
       {r.manual && <Button style={{gridColumn:"1 / -1",justifySelf:"start"}} size="compact-xs" variant="subtle" onClick={()=>saveRows(mixed.map((n,j)=>j===i?{...n,manual:false}:n))}>Use parsed count</Button>}
        </div>)}
        {projection.active.length > 0 && !projection.incomplete && <Group justify="space-between">
          <Text size="xs">Chisel spend</Text><Text size="xs" fw={600}>{fcSep(costs.bookedItemCosts.chisel_chaos,false,2)}</Text>
        </Group>}
        {warning && <Group gap={6} wrap="nowrap" align="flex-start"><IconAlertTriangle size={16} color={COLOR.warning} style={{flexShrink:0}}/><Text size="xs" c={COLOR.warning}>{warning.summary}</Text></Group>}
       {projection.over && <Alert color="yellow" p="xs"><Text size="xs">Chisels are charged on {projection.charged} maps, but this session contains only {maps.length}. Check the map counts.</Text></Alert>}
       </Stack> : <>
            <SimpleGrid cols={2} style={{ alignItems: 'flex-end' }}>
              <Select label="Type" data={chiselOptions} value={settings.chiselType || null}
                onChange={(v) => {
                  const next = nextChiselSelection(settings, v);
                  updateSetting('chiselType', next.chiselType);
                  updateSetting('chiselUsed', next.chiselUsed);
                  updateSetting('chiselPrice', next.chiselPrice);
                }}
                size="xs" clearable searchable placeholder="— None —"
                leftSection={settings.chiselType ? <PoeItemIcon name={chiselItemName(settings.chiselType)} size={16} category="chisel" /> : undefined}
                renderOption={({ option }) => (
                  <Group gap={6} wrap="nowrap">
                    {option.value && <PoeItemIcon name={chiselItemName(option.value)} size={16} category="chisel" />}
                    <Text size="xs">{option.label}</Text>
                  </Group>
                )} />
              <PriceInput label="Price per map" selectValue={(state) => state.settings.chiselPrice}
                onChange={(v) => updateSetting('chiselPrice', v)} divinePrice={divinePrice}
                placeholder={settings.chiselType ? 'e.g. 150c' : '—'} />
            </SimpleGrid>
          </>}
      {settings.leagueName==='Covens' && !legacy && <Button size="compact-xs" variant="subtle"
         disabled={mixed?.some(r=>!r.name) || !chiselOptions.some(o=>o.value && !mixed?.some(r=>r.name===o.value))}
         onClick={()=>saveRows([...(mixed ?? (settings.chiselType ? [{name:settings.chiselType,maps:maps.length,price:settings.chiselPrice,manual:false}] : [])),{name:'',maps:0,price:null}])}>+ Add chisel</Button>}
       </AdvSection>
          <AdvSection title="Rolling Costs" status={completeness.sections.rolling}>
            <Text size="xs" c="dimmed">Enter the quantity bought and total paid. Use x20 or *20 for a price of 20c each.</Text>
            <SimpleGrid cols={3}>
              <Text size="xs" fw={600} c="dimmed">Item</Text>
              <Text size="xs" fw={600} c="dimmed">Qty bought</Text>
              <Text size="xs" fw={600} c="dimmed">Total paid</Text>
            </SimpleGrid>
            <SimpleGrid cols={3} style={{ alignItems: 'center' }}>
              <Group gap={4} wrap="nowrap"><PoeItemIcon name="Chaos Orb" size={16} category="orb" /><Text size="xs">Chaos</Text></Group>
              <NumberInput size="xs" value={settings.advChaos} onChange={(v) => updateAdvSetting('advChaos', Number(v))} min={0} />
              <Text size="xs" c="dimmed">{settings.advChaos}c</Text>
            </SimpleGrid>
            <SimpleGrid cols={3} style={{ alignItems: 'center' }}>
              <Group gap={4} wrap="nowrap"><PoeItemIcon name="Exalted Orb" size={16} category="orb" /><Text size="xs">Exalted</Text></Group>
              <NumberInput size="xs" value={settings.advExalt} onChange={(v) => updateAdvSetting('advExalt', Number(v))} min={0} />
              <PriceInput showUnitCost quantity={settings.advExalt ?? 0} rollingKey="advExaltPrice" selectValue={(state) => state.settings.advExaltPrice} divinePrice={divinePrice} placeholder="total paid" />
            </SimpleGrid>
            <SimpleGrid cols={3} style={{ alignItems: 'center' }}>
              <Group gap={4} wrap="nowrap"><PoeItemIcon name="Originator's Exalted Orb" size={16} category="orb" /><Text size="xs">Originator&apos;s Exalted Orb</Text></Group>
              <NumberInput aria-label="Originator's Exalted Orbs bought" size="xs" value={settings.advOriginatorExalt ?? 0} onChange={(v) => updateAdvSetting('advOriginatorExalt', Number(v))} min={0} allowDecimal={false} />
              <PriceInput showUnitCost quantity={settings.advOriginatorExalt ?? 0} rollingKey="advOriginatorExaltPrice" selectValue={(state) => state.settings.advOriginatorExaltPrice ?? 0} divinePrice={divinePrice} placeholder="total paid" />
            </SimpleGrid>
            <SimpleGrid cols={3} style={{ alignItems: 'center' }}>
              <Group gap={4} wrap="nowrap"><PoeItemIcon name="Orb of Scouring" size={16} category="orb" /><Text size="xs">Scour</Text></Group>
              <NumberInput size="xs" value={settings.advScour} onChange={(v) => updateAdvSetting('advScour', Number(v))} min={0} />
              <PriceInput quantity={settings.advScour ?? 0} rollingKey="advScourPrice" selectValue={(state) => state.settings.advScourPrice} divinePrice={divinePrice} placeholder="total paid" />
            </SimpleGrid>
            <SimpleGrid cols={3} style={{ alignItems: 'center' }}>
              <Group gap={4} wrap="nowrap"><PoeItemIcon name="Orb of Alchemy" size={16} category="orb" /><Text size="xs">Alch</Text></Group>
              <NumberInput size="xs" value={settings.advAlch} onChange={(v) => updateAdvSetting('advAlch', Number(v))} min={0} />
              <PriceInput quantity={settings.advAlch ?? 0} rollingKey="advAlchPrice" selectValue={(state) => state.settings.advAlchPrice} divinePrice={divinePrice} placeholder="total paid" />
            </SimpleGrid>
          </AdvSection>
          <AdvSection title="Delirium Orbs" status={completeness.sections.delirium}>
            {sessionOrbMode ? <>
              <DeliriumSpendInputs rows={settings.deliriumOrbSpend ?? []}
                onChange={rows => updateAdvSetting('deliriumOrbSpend', rows)} />
              <Text size="xs">{deliTotal.toLocaleString()}c spent
                {maps.length > 0 ? ` · ${deliPerMap.toFixed(2)}c per map` : ' · per map available after first map'}</Text>
            </> : <>
            <Select label="Orb Type" data={deliriumOrbOptions} value={settings.advDeliOrbType || null}
              onChange={(v) => {
                const next = nextDeliriumSelection(settings, v);
                updateAdvSetting('advDeliOrbType', next.advDeliOrbType);
                updateAdvSetting('advDeliOrbQtyPerMap', next.advDeliOrbQtyPerMap);
                updateAdvSetting('advDeliOrbPriceEach', next.advDeliOrbPriceEach);
              }} size="xs" placeholder="Type to search..." searchable clearable
              leftSection={settings.advDeliOrbType ? <PoeItemIcon name={deliOrbItemName(settings.advDeliOrbType)} size={16} category="orb" /> : undefined}
              renderOption={({ option }) => (
                <Group gap={6} wrap="nowrap">
                  {option.value && <PoeItemIcon name={deliOrbItemName(option.value)} size={16} category="orb" />}
                  <Text size="xs">{option.label}</Text>
                </Group>
              )} />
            <SimpleGrid cols={2} style={{ alignItems: 'flex-end' }}>
              <NumberInput label="Orbs paid per map" size="xs" value={settings.advDeliOrbQtyPerMap}
                allowDecimal={false} allowNegative={false} min={0} max={paidDeliriumOrbLimit(deviceLeague)}
                onChange={(v) => {
                  const count = Number(v);
                  if (Number.isSafeInteger(count) && count >= 0 && count <= paidDeliriumOrbLimit(deviceLeague)) {
                    updateAdvSetting('advDeliOrbQtyPerMap', count);
                  }
                }} />
              <PriceInput freeKey={"deli:"+settings.advDeliOrbType} label="Price each" selectValue={(state) => state.settings.advDeliOrbPriceEach}
                onChange={(v) => updateAdvSetting('advDeliOrbPriceEach', v)} divinePrice={divinePrice} placeholder="e.g. 0.5d" />
            </SimpleGrid>
            <Text size="xs" c="teal" style={{ visibility: deliPerMap > 0 ? 'visible' : 'hidden' }} aria-hidden={deliPerMap <= 0}>
              → {deliPerMap.toFixed(2)}c per map
            </Text>
            </>}
          </AdvSection>
          {showAstrolabe && (
          <AdvSection title="Astrolabe" status={completeness.sections.astrolabe}>
            <Text size="xs" c="dimmed">Enter the price per Astrolabe and the number used this session.</Text>
            <Select label="Type" data={astrolabeOptions} value={settings.advAstrolabeType || null}
              onChange={(v) => {
                const next = nextAstrolabeSelection(settings, v);
                updateAdvSetting('advAstrolabeType', next.advAstrolabeType);
                updateAdvSetting('advAstrolabePrice', next.advAstrolabePrice);
                updateAdvSetting('advAstrolabeCount', next.advAstrolabeCount);
              }} size="xs" placeholder="Select astrolabe..." clearable searchable
              leftSection={settings.advAstrolabeType ? <PoeItemIcon name={settings.advAstrolabeType} size={16} category="astrolabe" /> : undefined}
              renderOption={({ option }) => (
                <Group gap={6} wrap="nowrap">
                  {option.value && <PoeItemIcon name={option.value} size={16} category="astrolabe" />}
                  <Text size="xs">{option.label}</Text>
                </Group>
              )} />
            <SimpleGrid cols={2} style={{ alignItems: 'flex-end' }}>
              <PriceInput freeKey={"astrolabe:"+settings.advAstrolabeType} label="Price each" selectValue={(state) => state.settings.advAstrolabePrice}
                onChange={(v) => updateAdvSetting('advAstrolabePrice', v)} divinePrice={divinePrice} placeholder="e.g. 1d" />
              <NumberInput label="Count used" size="xs" value={settings.advAstrolabeCount}
                onChange={(v) => updateAdvSetting('advAstrolabeCount', Number(v))} min={0} />
            </SimpleGrid>
            <Text size="xs" c="teal" style={{ visibility: astrolabeTotal > 0 ? 'visible' : 'hidden' }} aria-hidden={astrolabeTotal <= 0}>
              → {astrolabeTotal.toFixed(1)}c total ({settings.advAstrolabeCount} × {settings.advAstrolabePrice.toFixed(1)}c)
            </Text>
          </AdvSection>
          )}
          <AdvSection title="Gem Leveling" status={completeness.sections.gem}>
            <Text size="xs" c="dimmed">
              Tracked separately — gem buy cost and sell value are both excluded from map profit.
              Enter the gem name to auto-exclude matching items when you import a loot CSV.
            </Text>
            <GemNameInput />
            <NumberInput label="Gems leveled" size="xs" value={settings.advGemCount}
              onChange={(v) => updateAdvSetting('advGemCount', Number(v))} min={0} />
            <SimpleGrid cols={2} style={{ alignItems: 'flex-end' }}>
              <PriceInput label="Buy price each (lvl 1)" selectValue={(state) => state.settings.advGemBuyPrice}
                onChange={(v) => updateAdvSetting('advGemBuyPrice', v)} divinePrice={divinePrice}
                placeholder="e.g. 100c" />
              <PriceInput label="Sell price each (leveled)" selectValue={(state) => state.settings.advGemSellPrice}
                onChange={(v) => updateAdvSetting('advGemSellPrice', v)} divinePrice={divinePrice}
                placeholder="e.g. 300c" />
            </SimpleGrid>
            {settings.advGemCount > 0 && (
              <Stack gap={2} pt={2}>
                <Group justify="space-between">
                  <Text size="xs" c="dimmed">Buy cost total</Text>
                  <Text size="xs" c="red">{gemBuyTotal.toFixed(0)}c</Text>
                </Group>
                <Group justify="space-between">
                  <Text size="xs" c="dimmed">Sell value total</Text>
                  <Text size="xs" c="teal">{gemSellTotal.toFixed(0)}c</Text>
                </Group>
                <Group justify="space-between">
                  <Text size="xs" fw={700}>Net gem P&amp;L</Text>
                  <Text size="xs" fw={700} c={gemNetPL >= 0 ? 'green' : 'red'}>
                    {gemNetPL >= 0 ? '+' : ''}{gemNetPL.toFixed(0)}c
                  </Text>
                </Group>
                {settings.advGemName && (
                  <Text size="xs" c="violet" style={{ fontStyle: 'italic' }}>
                    CSV auto-excludes: &quot;{settings.advGemName}&quot;
                  </Text>
                )}
              </Stack>
            )}
          </AdvSection>
          {showSplit && (
          <AdvSection title="Split Session" status={completeness.sections.split}>
            <Group gap={6} wrap="nowrap">
              {/* Fractured Fossil = the actual split fossil (session-16 review
                  correction; Shuddering was wrong). The beast-orb icon was
                  dropped: beasts aren't reliably in the economy icon cache and
                  a wrong/absent icon confuses more than it helps. */}
              <PoeItemIcon name="Fractured Fossil" size={16} />
              <Text size="xs" c="dimmed">Running split maps? Each map is split from a base map (costs 1 split op). Formula: (map + chisel + split cost) ÷ 2 per map. Deli orbs and rolling costs are NOT halved.</Text>
            </Group>
            <SimpleGrid cols={2} style={{ alignItems: 'flex-end' }}>
              <PriceInput label="Price per split" description="cost of your split method (beast or fossil)"
                selectValue={(state) => state.settings.advSplitPrice} onChange={(v) => updateAdvSetting('advSplitPrice', v)}
                divinePrice={divinePrice} placeholder="0 = disabled" />
              <Stack gap={0}>
                <Text size="xs" fw={500}>Splits needed</Text>
                <Text size="xs" c="dimmed" mt={2}>
                  {maps.length > 0 ? `${Math.ceil(maps.length / 2)} (${maps.length} maps ÷ 2)` : 'parse maps first'}
                </Text>
              </Stack>
            </SimpleGrid>
            {isSplit && <Text size="xs" c="teal">→ +{(settings.advSplitPrice / 2).toFixed(2)}c/map</Text>}
          </AdvSection>
          )}
          <Divider />
          <Group justify="space-between">
            <Text size="sm" fw={700}>Session costs (total)</Text>
            <Text size="sm" fw={700} style={{ fontVariantNumeric: 'tabular-nums' }}>{fcSep(rollingSessionTotal, false, 2)}</Text>
          </Group>
          <Text size="xs" c="dimmed">
            Includes rolling currency, astrolabes and {deliTotal.toLocaleString()}c of Delirium Orbs.
          </Text>
          <Button color="blue" onClick={closeAdv}>Done</Button>
        </Stack>
      </Modal>

      {/* ── Scarab-preset save modal (name only; Sad 2026-07-09 — replaces the
          always-visible name field, consolidated with Load into one menu) ── */}
      <Modal opened={presetSaveOpen} onClose={() => { setPresetSaveOpen(false); setPresetSaveName(''); }} title="Save Scarab Preset" size="sm">
        <Stack gap="sm">
          <TextInput label="Name" placeholder="e.g. Deli farming" autoFocus
            value={presetSaveName} onChange={(e) => setPresetSaveName(e.currentTarget.value)}
            onKeyDown={(e) => e.key === 'Enter' && doPresetSave()} />
          <Text size="xs" c="dimmed">
            {settings.scarabs.filter((s) => s.name.trim()).map((s) => s.name).join(', ') || 'No scarabs set'}
          </Text>
          <Button onClick={doPresetSave} disabled={!presetSaveName.trim()}>Save</Button>
        </Stack>
      </Modal>

      {/* Phase 1.5: explicit reprice confirmation for LOADED sessions — the
          only sanctioned way live prices reach a saved session's economics. */}
      <Modal opened={repriceConfirmOpen} onClose={() => setRepriceConfirmOpen(false)}
        title="Reprice saved session?" size="sm">
        <Stack gap="sm">
          <Text size="xs">
            This is a saved session{settings.leagueName ? ` from the ${settings.leagueName} league` : ''}.
            Fetching the current divine price will change its historical
            profit numbers. The session&apos;s league is never changed.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setRepriceConfirmOpen(false)}>Cancel</Button>
            <Button size="xs" color="yellow" onClick={confirmReprice}>Reprice using current economy</Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={pendingSessionLeague !== null} onClose={() => setPendingSessionLeague(null)}
        title="Assign league to saved session?" size="sm">
        <Stack gap="sm">
          <Text size="xs">
            This saved session has no recorded league. Assigning {pendingSessionLeague ?? 'this league'}
            {' '}repairs that missing provenance and unlocks sharing. It does not change historical prices,
            and a recorded league cannot be reassigned here later.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setPendingSessionLeague(null)}>Cancel</Button>
            <Button size="xs" onClick={() => {
              if (pendingSessionLeague) assignMissingSessionLeague(pendingSessionLeague);
              setPendingSessionLeague(null);
            }}>
              Assign {pendingSessionLeague ?? 'league'}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Card
        ref={panelRef}
        shadow={embedded ? undefined : 'sm'}
        padding={embedded ? 0 : (isMaximized ? 'md' : 'sm')}
        radius="md"
        withBorder={!embedded}
        h={embedded ? 'auto' : '100%'}
        className={`investment-card investment-refined${isMaximized ? ' is-maximized' : ''}`}
        style={{ background: embedded ? 'transparent' : undefined, overflow: embedded ? 'visible' : 'auto' }}
      >
        <div className="investment-context-row">
          {/* Panel title removed (redundant with the tab label — same call as the
              Sessions panel). The header slot hosts the league override instead
              (rollover D4/D5): '' = auto-detect via poe.ninja probe; anything
              else bypasses the probe entirely — including the D5 case of
              detection sticking on an ended event. */}
          <Select
            size={isMaximized ? 'sm' : 'xs'} searchable
            data={leagueOptions}
            value={leagueSelectValue}
            onChange={handleLeagueChange}
            onDropdownOpen={loadLeagueOptions}
            comboboxProps={{ withinPortal: true }}
            disabled={historical && !!settings.leagueName.trim()}
            title={historical
              ? (settings.leagueName.trim()
                ? 'Saved-session league provenance is fixed and cannot be reassigned here'
                : 'Choose the league once to repair this saved session\'s missing provenance')
              : 'League — leave on Auto unless detection picks the wrong league'}
            style={{ minWidth: 0, width: '100%' }}
          />
          <Tooltip label="Total investment divided by maps run. Includes the map, map device, preparation and session costs." withArrow multiline w={280}>
            <Badge size={isMaximized ? 'md' : 'sm'} color="gray" variant="outline"
              className="investment-cost-per-map">
              {sessionOrbMode && !maps.length ? '—' : totalPerMapFull.toLocaleString('en', { maximumFractionDigits: 2 })}c/map
            </Badge>
          </Tooltip>
        </div>

        <Stack gap={isMaximized ? 10 : 6}>
          <LeagueScheduleNotice league={settings.leagueName} session auto={!leagueOverride} />
          {liveLeagueMismatch && (
            <Alert color="yellow" variant="light" p="xs" title="Previous-league working session">
              <Text size={isMaximized ? 'sm' : 'xs'}>
                This session belongs to {settings.leagueName}. Automatic league and divine-price updates are paused
                {confirmedActiveLeague ? ` while ${confirmedActiveLeague} is active` : ''}. Use Sessions to save it or start a new session.
              </Text>
            </Alert>
          )}
          {completeness.hasIncompleteCosts && (
            <Alert color="yellow" variant="light" p="xs" title="Costs incomplete">
              <Text size={isMaximized ? 'sm' : 'xs'}>
                Add current-run prices or usage for {completeness.incompleteCostLabels.join(', ')}.
                {' '}Until then, those items are excluded from investment and profit.
              </Text>
            </Alert>
          )}
          <div className="investment-overview">
            <div className="investment-summary-grid">
              <InvestmentMetric label={
                crossLeague ? (
                  <Tooltip label={historicalPriceTooltip} withArrow multiline w={280}>
                    <span className="investment-historical-price-label">
                      {compactPanel ? compactHistoricalDivinePriceLabel : historicalDivinePriceLabel}
                    </span>
                  </Tooltip>
                ) : (
                  'Divine price'
                )
              }>
                <NumberInput
                  value={settings.divinePrice || ''} placeholder="—" aria-label="Divine price in chaos"
                  onChange={(v) => { setFailedQuote(undefined); setDivinePriceManual(Number(v)); }}
                  suffix="c" size={isMaximized ? 'md' : 'sm'} hideControls
                  className="investment-divine-input"
                  styles={{ input: { textAlign: 'center', fontWeight: 700, fontSize: FONT.stat } }}
                  rightSection={
                    <ActionIcon size="sm" variant="subtle" color="gray" loading={fetchingPrice}
                      onClick={handleFetchPrice} aria-label="Fetch divine price from poe.ninja"
                      title="Fetch from poe.ninja">
                      <IconRefresh size={13} />
                    </ActionIcon>
                  }
                  rightSectionPointerEvents="all"
                />
                {(!settings.divinePrice || failedRefresh) && <Text size="xs" c="dimmed" ta="center" role="status">
                  {failedRefresh && failedQuote.reason === 'unconfirmed' && !confirmedLeagueSync()
                    ? 'League unconfirmed. Retry or choose your league manually in Investment.'
                    : 'Price unavailable. Choose your league manually in Investment or enter a chaos price.'}{' · '}<Anchor component="button" type="button" size="xs" disabled={fetchingPrice}
                    onClick={handleFetchPrice}>Retry</Anchor>
                </Text>}
              </InvestmentMetric>

              <InvestmentMetric label="Session costs">
                <div className="investment-summary-static-value">
                  <Text fw={700} className="investment-summary-value" style={{
                    color: rollingSessionTotal > 0 ? COLOR.text : COLOR.dim,
                  }}>
                    {rollingSessionTotal > 0 ? fcSep(rollingSessionTotal) : '—'}
                  </Text>
                </div>
              </InvestmentMetric>
            </div>

            <Group className="investment-overview-actions" gap={4} wrap="nowrap">
              <Button
                variant="default"
                size={isMaximized ? 'sm' : 'xs'}
                leftSection={<IconSettings size={12} />}
                onClick={openAdv}
                style={{ flex: 1 }}
              >
                Advanced Costs
              </Button>
              <Tooltip label="Reset all costs (keeps divine price)">
                <ActionIcon size={isMaximized ? 36 : 30} variant="default" aria-label="Reset all costs"
                  onMouseEnter={() => setHoveredReset(true)}
                  onMouseLeave={() => setHoveredReset(false)}
                  style={hoveredReset ? { color: 'var(--mantine-color-red-4)', borderColor: 'var(--mantine-color-red-7)' } : undefined}
                  onClick={() => {
                    setHoveredReset(false);
                    updateSetting('threadSlots', []);
                    updateSetting('ember', undefined);
                    updateSetting('mapEnchants', undefined);
                    updateSetting('freeInvestmentPrices', undefined);
                    updateSetting('rollingUnitPrices', undefined);
                    updateSetting('baseMapCost', 0);
                    updateSetting('chiselRows', settings.leagueName === 'Covens' ? [] : undefined);
                    updateSetting('chiselUsed', false);
                    updateSetting('chiselType', '');
                    updateSetting('chiselPrice', 0);
                    updateSetting('scarabs', Array(MAP_DEVICE_SLOT_COUNT).fill(null).map(() => ({ name: '', cost: 0 })));
                    updateAdvSetting('advChaos', 0);
                    updateAdvSetting('advExalt', 0);
                    updateAdvSetting('advExaltPrice', 0);
                    updateAdvSetting('advOriginatorExalt', 0);
                    updateAdvSetting('advOriginatorExaltPrice', 0);
                    updateAdvSetting('advScour', 0);
                    updateAdvSetting('advScourPrice', 0);
                    updateAdvSetting('advAlch', 0);
                    updateAdvSetting('advAlchPrice', 0);
                    updateAdvSetting('advDeliOrbType', '');
                    updateAdvSetting('advDeliOrbQtyPerMap', 0);
                    updateAdvSetting('advDeliOrbPriceEach', 0);
                    if (settings.deliriumOrbSpend) updateAdvSetting('deliriumOrbSpend', []);
                    updateAdvSetting('advSplitPrice', 0);
                    updateAdvSetting('advAstrolabeType', '');
                    updateAdvSetting('advAstrolabePrice', 0);
                    updateAdvSetting('advAstrolabeCount', 0);
                    updateAdvSetting('advGemCount', 0);
                    updateAdvSetting('advGemBuyPrice', 0);
                    updateAdvSetting('advGemSellPrice', 0);
                    updateAdvSetting('advGemName', '');
                  }}>
                  <IconTrash size={15} />
                </ActionIcon>
              </Tooltip>
            </Group>
          </div>

          {warning && <button type="button" onClick={openAdv} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 9px',width:'100%',background:'var(--mantine-color-yellow-light)',border:'1px solid var(--mantine-color-yellow-outline-hover)',borderLeft:'3px solid '+COLOR.warning,borderRadius:5,textAlign:'left',color:COLOR.warning,cursor:'pointer'}}>
             <IconAlertTriangle size={17} style={{flexShrink:0}}/><span style={{flex:1}}><Text component="span" display="block" size="xs" fw={700}>{warning.title}</Text><Text component="span" display="block" size="xs" c={COLOR.textSoft}>{warning.detail}</Text></span><IconChevronRight size={15}/></button>}
           {/* Active cost indicators stay grouped with the authored cost context. */}
          {(projection.active.length || (projection.legacy && settings.chiselType) || isSplit || deliPerMap > 0 || astrolabeTotal > 0) && (
            <Group className="investment-cost-badges" gap={4} wrap="wrap" justify="center">
              {projection.active.map(r=><Badge key={r.name} color="yellow" variant="light" onClick={openAdv}>{r.name} · {r.maps} maps</Badge>)}{!mixed && settings.chiselType && (
                <Badge size="sm" color="yellow" variant="light" style={{ cursor: 'pointer' }} onClick={openAdv}
                  leftSection={<PoeItemIcon name={chiselItemName(settings.chiselType)} size={16} category="chisel" />}>
                  {settings.chiselType}{settings.chiselPrice > 0 ? ` ${settings.chiselPrice}c` : ''}
                </Badge>
              )}
              {isSplit && (
                <Badge size="sm" color="cyan" variant="light" style={{ cursor: 'pointer' }} onClick={openAdv}>
                  Split {settings.advSplitPrice}c
                </Badge>
              )}
              {deliPerMap > 0 && (
                <Badge size="sm" color="grape" variant="light" style={{ cursor: 'pointer' }} onClick={openAdv}
                  leftSection={<PoeItemIcon name={deliOrbItemName(settings.advDeliOrbType)} size={16} category="orb" />}>
                  Deli {deliPerMap.toFixed(1)}c
                </Badge>
              )}
              {astrolabeTotal > 0 && (
                <Badge size="sm" color="teal" variant="light" style={{ cursor: 'pointer' }} onClick={openAdv}
                  leftSection={<PoeItemIcon name={settings.advAstrolabeType} size={16} category="astrolabe" />}>
                  Astro {astrolabeTotal.toFixed(0)}c
                </Badge>
              )}
              {oneTimeScarabs > 0 && (
                <Badge size="sm" color="teal" variant="outline" leftSection={<IconLock size={11} />}>
                  Preserved {oneTimeScarabs.toFixed(0)}c
                </Badge>
              )}
            </Group>
          )}

          {/* Gem P&L — separate row, not mixed with investment */}
          {settings.advGemCount > 0 && (
            <Group className="investment-cost-badges" gap={4} justify="center">
              <Badge size="sm" color={gemNetPL >= 0 ? 'green' : 'red'} variant="light" style={{ cursor: 'pointer' }} onClick={openAdv}>
                Gems: {gemNetPL >= 0 ? '+' : ''}{gemNetPL.toFixed(0)}c net ({settings.advGemCount} leveled)
              </Badge>
            </Group>
          )}

          {deviceRules && <DeviceInvestmentInputs maps={maps} settings={settings} update={updateSetting}
            league={deviceLeague} historical={historical} readOnly={crossLeague} rules={deviceRules} />}
          {(!deviceRules || settings.scarabs.some(slot => slot.name)) && <>
          <div className="investment-scarab-header">
            <Group gap={5} wrap="nowrap">
              <SectionLabel>Map-device scarabs</SectionLabel>
              {hasPreservation && (
                <Tooltip
                  label="Horned Scarab of Preservation detected — only Preservation scarabs are counted per-map. All other scarabs are treated as a one-time cost."
                  withArrow multiline w={240}>
                  <span
                    aria-label="Preservation active"
                    style={{ color: COLOR.profit, cursor: 'help', display: 'inline-flex', alignItems: 'center' }}
                  >
                    <IconLock size={10} />
                  </span>
                </Tooltip>
              )}
            </Group>
            <div className="investment-preset-control">
              <Menu shadow="md" width={220} position="bottom-end">
                <Menu.Target>
                  <Button fullWidth size={isMaximized ? 'sm' : 'xs'} variant="default" rightSection={<IconChevronDown size={10} />}>Presets</Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconDeviceFloppy size={13} />}
                    disabled={!settings.scarabs.some((s) => s.name.trim())}
                    onClick={() => setPresetSaveOpen(true)}>
                    Save current as…
                  </Menu.Item>
                  {scarabPresets.length > 0 && (
                    <>
                      <Menu.Divider />
                      <Menu.Label>Load preset</Menu.Label>
                      {scarabPresets.map((p) => (
                        <Menu.Item key={p.id}
                          rightSection={<ActionIcon size="sm" variant="subtle" aria-label={`Delete preset ${p.name}`}
                            onMouseEnter={() => setHoveredPresetTrashId(p.id)}
                            onMouseLeave={() => setHoveredPresetTrashId(null)}
                            style={{ color: hoveredPresetTrashId === p.id ? 'var(--mantine-color-red-4)' : 'var(--mantine-color-dimmed)' }}
                            onClick={(e) => { e.stopPropagation(); setHoveredPresetTrashId(null); deleteScarabPreset(p.id); }}>
                            <IconTrash size={13} /></ActionIcon>}
                          onClick={() => loadScarabPreset(p.id)}>
                          <Tooltip label={p.scarabs.filter((s) => s.name.trim()).map((s) => s.name).join(', ') || '(empty)'} withArrow position="left">
                            <Text size="xs" lineClamp={1}>{p.name}</Text>
                          </Tooltip>
                        </Menu.Item>
                      ))}
                    </>
                  )}
                </Menu.Dropdown>
              </Menu>
            </div>
          </div>

          <Stack gap={4} className="investment-scarab-list">
            {settings.scarabs.map((_, i) => (
              <Group key={i} gap={4} wrap="nowrap" className="investment-scarab-row">
                <ScarabNameInput index={i} size={isMaximized ? 'sm' : 'xs'} />
                <PriceInput freeKey={"scarab:"+i+":"+settings.scarabs[i].name} selectValue={(state) => state.settings.scarabs[i].cost} onChange={(v) => updateScarab(i, 'cost', v)}
                  divinePrice={divinePrice} placeholder="0c" size={isMaximized ? 'sm' : 'xs'}
                  previewWidth={compactPanel ? 38 : 52} compactSpacing={compactPanel}
                  style={{ width: isMaximized ? 120 : compactPanel ? 68 : 100, flexShrink: 0 }} />
              </Group>
            ))}
          </Stack>
          </>}
        </Stack>
      </Card>
    </>
  );
};
