import { isChiselCard } from '../../../shared/chiselCard';
import { Modal, Stack, Text, Alert, Textarea, ScrollArea, Group, Button } from '@mantine/core';
import { useRef, useState } from 'react';
import { useSessionStore } from '../store/useSessionStore';
import { parseDiscordExport, type DiscordImport } from '../utils/parseDiscordExport';
import { decodeStrategySetupCode, isStrategySetupCode, type StrategySetupCode } from '../../../shared/strategySetupCode';
import { decodeDiscordSharePayload, looksLikeBrotliDiscordShareWire } from '../utils/discordShareWire';
import { buildImportPreview, type StrategyImport } from '../utils/importPreview';
import { StrategyImportPreview } from './StrategyImportPreview';
import { reusableCovens } from '../../../shared/covensImport';
import { IconClipboard, IconTransferIn, IconReplace } from '@tabler/icons-react';
import { COLOR, FONT } from '../utils/uiTokens';

interface Props {
  opened: boolean;
  onClose: () => void;
  onLoadBuild: (parsed: DiscordImport) => void;
  onLoadSetup: (setup: StrategySetupCode) => void;
}

export const ImportModal = ({ opened, onClose, onLoadBuild, onLoadSetup }: Props) => {
  const divinePrice = useSessionStore((s) => s.settings.divinePrice);
  const [importText, setImportText] = useState('');
  const [result, setResult] = useState<StrategyImport | null>(null);
  const [parseError, setParseError] = useState(false);
  const [importDivPrice, setImportDivPrice] = useState(divinePrice || 300);
  const [pasteError, setPasteError] = useState(false);
  const parseSequence = useRef(0);

  const handleClose = () => {
    parseSequence.current += 1;
    setPasteError(false);
    onClose();
    setImportText(''); setResult(null); setParseError(false);
  };

  const handleTextChange = async (text: string) => {
    const sequence = ++parseSequence.current;
    setPasteError(false);
    setImportText(text); setResult(null); setParseError(false);
    const mixedCard = isChiselCard(text.trim());
    if (!mixedCard && /^(?:wls\d+\.|wl(?![23]\.)\d+\.)/i.test(text.trim())) {
      const setup = decodeStrategySetupCode(text);
      setResult(setup ? { kind: 'setup', value: setup } : null);
      setParseError(!setup);
      return;
    }
    if (text.trim().length <= 50) return;
    let parsed: DiscordImport | null = null;
    if (looksLikeBrotliDiscordShareWire(text)) {
      try {
        const decoded = await window.api.decodeDiscordShare(text);
        parsed = decoded.payloadJson ? decodeDiscordSharePayload(decoded.payloadJson) : null;
      } catch { parsed = null; }
    } else {
      parsed = parseDiscordExport(text);
      if (mixedCard && !parsed?.chiselTypes) parsed = null;
    }
    if (sequence !== parseSequence.current) return;
    if (parsed?.covens) {
      const setup: StrategySetupCode = {version: 1, kind: 'setup', title: parsed.strategyName, notes: parsed.strategyNotes,
        league: parsed.league, mapType: parsed.mapType === '8-mod' ? '8-mod' : '6-mod', chisel: parsed.chisel || null,
        ...(parsed.chiselTypes && {chiselTypes: parsed.chiselTypes}), scarabs: [], delirium: null, astrolabe: parsed.astroType || null, atlasTreeUrl: parsed.atlasTreeUrl || null,
        runRegex: parsed.runRegex, covens: reusableCovens(parsed.covens),
        ...(parsed.covens.orbs ? {deliriumOrbTypes: parsed.covens.orbs.map(row => row.id)} : {}),
        party: {group: parsed.isGroupPlay, size: parsed.groupSize},
        multiplyingModifiers: {allocated: parsed.multiplyingModifiersAllocated, fragmentCount: parsed.multiplyingModifiersFragmentCount},
      };
      if (!isStrategySetupCode(setup)) { setResult(null); setParseError(true); return; }
      const recorded = looksLikeBrotliDiscordShareWire(text)
        ? buildImportPreview({kind: 'discord', value: parsed}).history ?? undefined : undefined;
      setResult({kind: 'setup', value: setup, atlasDrops: parsed.covens.atlas_drops, recorded});
    } else setResult(parsed ? { kind: 'discord', value: parsed } : null);
    setParseError(!parsed && text.trim().length > 100);
  };

  const handleLoad = () => {
    if (!result) return;
    if (result.kind === 'setup') onLoadSetup(result.value);
    else onLoadBuild(result.value);
    handleClose();
  };


  const paste = async () => {
    const sequence = ++parseSequence.current;
    try {
      const text = await navigator.clipboard.readText();
      if (sequence !== parseSequence.current) return;
      if (!text.trim()) { setPasteError(true); return; }
      await handleTextChange(text);
    } catch {
      if (sequence === parseSequence.current) setPasteError(true);
    }
  };

  return <Modal opened={opened} onClose={handleClose} size={660} centered scrollAreaComponent={ScrollArea.Autosize}
    styles={{content:{border:'1px solid '+COLOR.borderSoft,borderRadius:9},title:{flex:1},header:{paddingBottom:14},body:{paddingTop:2}}}
    title={<Group justify="space-between" gap={8} mr="xs">
      <Group gap={9}><IconTransferIn size={19} color={COLOR.textSoft} /><Text fw={600} size="md">Import Strategy</Text></Group>
      {result && <Button variant="subtle" size="compact-xs" leftSection={<IconReplace size={14} />}
        onClick={()=>{void handleTextChange('');}}>Use another code</Button>}
    </Group>}>
    <Stack gap="sm">
      {!result && <>
        <Textarea aria-label="Strategy code or Discord export" data-autofocus
          placeholder="Paste a setup code, share code or Discord export here"
          value={importText} onChange={(e) => { void handleTextChange(e.currentTarget.value); }}
          autosize minRows={4} maxRows={6} styles={{ input: { background:COLOR.bgRaised, fontSize: FONT.md, padding:12 } }} />
        {pasteError && <Text role="alert" size="xs" c="dimmed">Couldn’t read a code. Paste it directly into the box.</Text>}
        {parseError && <Alert color="red" variant="light" p="xs">
          <Text size="xs">Could not parse — paste a complete WraeclastLedger code or export. Newer code versions may require an app update.</Text>
        </Alert>}
        <Group justify="space-between" gap="sm">
          <Text size="xs" c={COLOR.textDim} style={{flex:'1 1 235px'}}>Use Copy setup code on the website or paste a code from a friend. You’ll see the setup before loading it.</Text>
          <Button variant="light" size="xs" leftSection={<IconClipboard size={15}/>} onClick={()=>void paste()}>Paste from clipboard</Button>
        </Group>
      </>}
      {result && <StrategyImportPreview data={buildImportPreview(result)} divinePrice={importDivPrice}
        panelDivinePrice={divinePrice} onDivinePrice={setImportDivPrice} onLoad={handleLoad} />}
    </Stack>
  </Modal>;
};
