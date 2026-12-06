import { ActionIcon, Alert, Badge, Box, Button, Combobox, Divider, Group, InputBase, Loader, Stack, Text, useCombobox } from '@mantine/core'
import { IconAlertTriangle, IconCheck, IconCopy, IconSettings } from '@tabler/icons-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { needsEnchantV2, compatibleShareCore } from '../../../shared/covensShareCosts'
import { COVENS_SHARE_UNAVAILABLE, COVENS_CHECK_FAILED, COST_CHECK_FAILED } from '../../../shared/authorHandoff';
import { createPortal } from 'react-dom'
import type { AuthorContext, AuthorResult, AuthorResults } from '../../../shared/authorHandoff'
import { shareCopyPresentation, shareStatusText, type DurableShareView } from '../../../shared/durableShare'
import { invalidateAuthorEpoch } from '../../../shared/authorRecognition'
import { normalizePublicAuthorName, PUBLIC_NAME_RETENTION_NOTICE, SHARE_STATUS_RETENTION_NOTICE } from '../../../shared/authorNames'
import { DISCORD_MSG_LIMIT } from '../utils/exportBudget'
import { discordClipboardText, discordPasteTarget, DISCORD_CODE_TOO_LONG, DISCORD_SHARE_COMMAND_MAX } from '../utils/discordShareWire'
import { COLOR, FONT } from '../utils/uiTokens'
import { useSessionStore } from '../store/useSessionStore'
import { AuthorConfirmationPanel } from './AuthorConfirmationPanel'
import { migrateStrategyTarget } from '../../../shared/strategyTarget'
import { safeStrategyReader } from '../utils/safeStrategyReader'
import { prepareSafeContinuation, refreshSafeAuthorState } from '../utils/safeStrategyTarget'
import { defaultShareConfirmation } from '../../../shared/shareIntent'
import { AuthorOperationPanel } from './AuthorOperationPanel'
import { observeShareWindowPresentation, type ShareWindowPresentation } from '../utils/shareWindowPresentation'
import { ShareStorageRecovery } from './ShareStorageRecovery'
import { useUIStore } from '../store/useUIStore'

import { ShareListingStatus } from './ShareListingStatus'

function ShareStatusHeading({ children, icon, color }: { children: ReactNode; icon: ReactNode; color?: string }) {
  return <Box style={{ position: 'relative', maxWidth: '100%' }}>
    <Box aria-hidden style={{ position: 'absolute', right: 'calc(100% + 7px)', top: '50%', transform: 'translateY(-50%)', display: 'flex' }}>{icon}</Box>
    <Text data-share-status-title fw={600} c={color} ta="center">{children}</Text>
  </Box>
}

export function AuthorShareControls({ removalEnabled, core, raw, blockReason, restorationError, onManage, onClose, fieldContainer, enabled, onTrackingChange, onPostedChange, onArchivedChange, onCompletedChange, onPresentationChange, onStorageRecovered, onCapabilityIssue, onCostSupport, legacyCostFormat, deferNotesAction }: {
  deferNotesAction: ReactNode
  removalEnabled?: boolean
  legacyCostFormat: boolean
  onCapabilityIssue: (message: string) => boolean
  onCostSupport: (supported: boolean) => void
  core: string; raw: string; blockReason: string | null; onManage: (initialAction?: 'recover') => void; fieldContainer: HTMLElement | null; enabled: boolean
  restorationError?: string | null
  onTrackingChange: (pending: boolean) => void; onClose: () => void
  onPostedChange: (posted: boolean) => void
  onArchivedChange: (archived: boolean) => void
  onCompletedChange: (completed: boolean | null) => void
  onPresentationChange: (presentation: ShareWindowPresentation | null) => void
  onStorageRecovered: () => void
}) {
  const preferences = useSessionStore(s => s.authorPreferences)
  const settings = useSessionStore(s => s.settings)
  const maps = useSessionStore(s => s.maps)
  const target = useMemo(() => migrateStrategyTarget(settings as unknown as Record<string, unknown>), [settings])
  const targetGeneration = target && target.state !== 'legacy_review' ? target.generation : null
  const sessionId = useSessionStore(s => `${s.activeSessionId ?? 'working'}:${s.sessionNonce}`)
  const sessionIdentity = useSessionStore(s => s.currentSessionIdentity)
  const [selection, setSelection] = useState<string | null>(preferences.defaultRegistrationId)
  const [newName, setNewName] = useState(!preferences.registrations.some(r => r.confirmed))
  const [name, setName] = useState('')
  const names = useCombobox({ onDropdownClose: () => names.resetSelectedOption() })
  const [loadedView, setLoadedView] = useState<{ scope: string; context: AuthorContext } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [storageRecovery, setStorageRecovery] = useState(false)
  const [recoveryWarning, setRecoveryWarning] = useState<AuthorContext | null>(null)
  const [recoveryGeneration, setRecoveryGeneration] = useState(0)
  const [observationError, setObservationError] = useState<string | null>(null)
  const visibleError = error ?? observationError ?? restorationError ?? null
  const errorElement = useRef<HTMLDivElement | null>(null)
  const [wire, setWire] = useState<({ context: AuthorContext } & AuthorResults['publication']) | null>(null)
  const [observedShare, setShare] = useState<DurableShareView | null>(null)
  const [nameRequest, setNameRequest] = useState<AuthorResults['resume-name']>(null)
  const [verifiedHere, setVerifiedHere] = useState<string | null>(null)
  const restoredNameFor = useRef<string | null>(null)
  const resumedShare = useRef<string | null>(null)
  const shownShareScope = useRef<{ sessionIdentity: string | null; targetGeneration: string | null } | null>(null)
  const share = shownShareScope.current?.sessionIdentity === sessionIdentity
    && shownShareScope.current?.targetGeneration === targetGeneration ? observedShare : null
  const windowPresentation = useRef<ShareWindowPresentation | null>(null)
  const selected = preferences.registrations.find(r => r.registrationId ===
    (target && target.state !== 'legacy_review' ? target.registrationId : selection))
  const confirmation = defaultShareConfirmation(!!target, !!selected?.confirmed)
  // A completed target's bookkeeping may change while the same share stays open.
  const context: AuthorContext = useMemo(() => ({ sessionId, generation: crypto.randomUUID() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, sessionIdentity, core, selection, name, confirmation, enabled, targetGeneration, recoveryGeneration])
  const active = useRef(context)
  active.current = context
  const currentTarget = useRef(target)
  currentTarget.current = target
  const shareScope = JSON.stringify([sessionIdentity, targetGeneration])
  // Edits invalidate Copy immediately, but the destination is already known.
  const destinationLoaded = loadedView?.scope === shareScope
  const ready = loadedView?.context === context
  windowPresentation.current = observeShareWindowPresentation(windowPresentation.current, shareScope, share)
  const presentation = windowPresentation.current
  const showFailure = (result: Extract<AuthorResult<keyof AuthorResults>, { ok: false }>) => {
    setError(result.error)
    setStorageRecovery(result.storageCode === 'damaged' || result.storageCode === 'recovery_required')
  }
  useEffect(() => { if (visibleError) errorElement.current?.scrollIntoView({ block: 'nearest' }) }, [visibleError])
  useEffect(() => { onTrackingChange(busy || share?.accepted === true); return () => onTrackingChange(false) }, [busy, share?.accepted, onTrackingChange])
  useEffect(() => { onPostedChange(share?.accepted === true); return () => onPostedChange(false) }, [share?.accepted, onPostedChange])
  useEffect(() => { onArchivedChange(presentation.compact); return () => onArchivedChange(false) }, [presentation.compact, onArchivedChange])
  useEffect(() => { onPresentationChange(presentation) }, [presentation, onPresentationChange])
  useEffect(() => () => onPresentationChange(null), [onPresentationChange])
  useEffect(() => {
    onCompletedChange(destinationLoaded ? share?.status === 'complete' : null)
    return () => onCompletedChange(null)
  }, [destinationLoaded, share?.status, onCompletedChange])
  useEffect(() => { setVerifiedHere(null) }, [sessionIdentity])
  useEffect(() => {
    if (!enabled) { resumedShare.current = null; setLoadedView(null); return }
    let stopped = false
    const current = () => !stopped && active.current === context
    const previousScope = shownShareScope.current
    if (!previousScope || previousScope.sessionIdentity !== sessionIdentity || previousScope.targetGeneration !== targetGeneration) {
      resumedShare.current = null
      setLoadedView(null); setShare(null); windowPresentation.current = null
    }
    shownShareScope.current = { sessionIdentity, targetGeneration }
    setWire(null); setNameRequest(null); setError(null); setObservationError(null); setBusy(false)
    setStorageRecovery(false); setRecoveryWarning(null)
    void (async () => {
      const activated = await window.api.authorHandoff({ action: 'activate', context })
      if (!current()) return
      if (!activated.ok) { showFailure(activated); return }
      if (sessionIdentity) {
        const result = await window.api.authorHandoff({ action: 'share-result', context, sessionIdentity, targetGeneration })
        if (!current()) return
        if (!result.ok) { showFailure(result); return }
        setShare(result.value)
        if (result.value && !result.value.archived && resumedShare.current !== result.value.id) {
          const refreshed = await window.api.authorHandoff({ action: 'share-refresh', shareId: result.value.id })
          if (!current()) return
          if (!refreshed.ok) { showFailure(refreshed); return }
          resumedShare.current = result.value.id
        }
        if (result.value && !result.value.archived && !currentTarget.current) {
          const resumed = await window.api.authorHandoff({ action: 'resume-name', context, sessionIdentity })
          if (!current()) return
          if (!resumed.ok) { showFailure(resumed); return }
          setNameRequest(resumed.value)
        }
        if (result.value && !result.value.archived && restoredNameFor.current !== sessionIdentity && !currentTarget.current) {
          restoredNameFor.current = sessionIdentity
          const restoredName = result.value.author.name
          const registration = preferences.registrations.find(r => r.confirmed && r.name === restoredName)
          if (registration) { setSelection(registration.registrationId); setNewName(false) }
          else { setSelection(null); setNewName(true); setName(result.value.author.name) }
        }
      }
      if (!current()) return
      setLoadedView({ scope: shareScope, context })
      const state = await window.api.authorHandoff({ action: 'state' })
      if (!current()) return
      if (state.ok) {
        const store = useSessionStore.getState()
        store.setAuthorPreferences(invalidateAuthorEpoch(store.authorPreferences, state.value.epoch))
      }
    })().catch(() => { if (current()) setError('Could not reach sharing. Your draft is kept; try again when the service is available.') })
    return () => { stopped = true; void window.api.authorHandoff({ action: 'activate', context: null }) }
    // Preferences are read only for initial field restoration, not as a new request trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context, enabled, sessionIdentity, targetGeneration])
  const prepareAndCopy = async (recoveryConfirmed = false) => {
    if (!ready || active.current !== context) return
    setBusy(true); setError(null)
    try {
      if (!sessionIdentity) throw new Error('The selected session is still loading. Try again when it is ready.')
      let value = wire?.context === context ? wire : null
      let selectedCore = core
      if ([9, 10].includes(JSON.parse(core)[0])) {
        const response = await window.api.authorHandoff({ action: 'share-formats', format: 'covens-costs-v1' }).catch(() => null)
        if (active.current !== context) return
        if (!response?.ok) throw new Error(COST_CHECK_FAILED)
        onCostSupport(response.value)
        const fields = JSON.parse(core)[12]
        const extended = ['enchants','ember_used','primary_enchant','deified_maps'].some(key => Object.hasOwn(fields,key))
        let enchantSupport = false
        if (extended && response.value) {
          const answer = await window.api.authorHandoff({ action: 'share-formats', format: needsEnchantV2(fields) ? 'covens-enchants-v2' : 'covens-enchants-v1' }).catch(() => null)
          if (active.current !== context) return
          if (!answer?.ok) throw new Error(COST_CHECK_FAILED)
          enchantSupport = answer.value
        }
        let itemsSupported = false
        if (JSON.parse(core)[0] === 10 && response.value) {
          const answer = await window.api.authorHandoff({ action: 'share-formats', format: 'booked-item-costs-v1' }).catch(() => null)
          if (active.current !== context) return
          if (!answer?.ok) throw new Error(COST_CHECK_FAILED)
          itemsSupported = answer.value
        }
        let purchaseSupported = false
        if (itemsSupported && fields.originator_purchase) {
          const answer = await window.api.authorHandoff({ action: 'share-formats', format: 'originator-costs-v1' }).catch(() => null)
          if (active.current !== context) return
          if (!answer?.ok) throw new Error(COST_CHECK_FAILED)
          purchaseSupported = answer.value
        }
        let rollsSupported = false
        if (itemsSupported && fields.encounters?.rolls) {
          const answer = await window.api.authorHandoff({ action: 'share-formats', format: 'encounter-rolls-v1' }).catch(() => null)
          if (active.current !== context) return
          if (!answer?.ok) throw new Error(COST_CHECK_FAILED)
          rollsSupported = answer.value
        }
        selectedCore = compatibleShareCore(core, response.value, enchantSupport, enchantSupport, itemsSupported, purchaseSupported, rollsSupported)
        if (value && (!value.share.core || JSON.parse(value.share.core)[0] !== JSON.parse(selectedCore)[0]
          || (extended || fields.originator_purchase || fields.encounters?.rolls) && JSON.stringify(JSON.parse(value.share.core)[12]) !== JSON.stringify(JSON.parse(selectedCore)[12]))) value = null
      }
      if (value?.share && [8,9,10].includes(JSON.parse(selectedCore)[0])) {
        const status = await window.api.authorHandoff({ action: 'share-result', context, sessionIdentity, targetGeneration, refresh: true })
        if (active.current !== context) return
        if (!status.ok) { showFailure(status); return }
        setShare(status.value)
        if (!status.value || status.value.status !== 'ready' || status.value.id !== value.share.id ||
          status.value.draftRevision !== value.share.draftRevision) return
      }
      if (!value) {
        let author = selected?.confirmed ? { name: selected.name, registration_id: selected.registrationId }
          : { name: normalizePublicAuthorName(name).name, registration_id: null }
        if (JSON.parse(selectedCore)[0] === 8) {
          const capability = await window.api.authorHandoff({ action: 'share-formats' }).catch(() => null)
          if (!capability?.ok) throw new Error(COVENS_CHECK_FAILED)
          if (!capability.value) throw new Error(COVENS_SHARE_UNAVAILABLE)
          if (active.current !== context) return
        }
        let preparedCore = selectedCore, revision: number | null = null
        if (target) {
          if (target.state !== 'ready') throw new Error('Choose Continue from the Strategy Browser for your next update.')
          await refreshSafeAuthorState()
          if (active.current !== context) return
          const detail = await safeStrategyReader.detail({ scope: 'current', snapshot_key: null, id: target.id,
            revision: target.revision, read_version: target.generation }, true)
          if (active.current !== context) return
          const proof = await prepareSafeContinuation(target, detail, useSessionStore.getState().authorPreferences, raw, maps.map(m => m.parsedAt), JSON.parse(core)[12])
          if (active.current !== context) return
          const tuple = JSON.parse(selectedCore); tuple[1] = proof.operation
          preparedCore = JSON.stringify(tuple); author = proof.author; revision = proof.revision
        }
        const r = await window.api.authorHandoff({ action: 'publication', context, core: preparedCore,
          metadata: { author, expected_revision: revision, confirmation_request_id: null },
          confirmation, newIntent: false, sessionIdentity, targetGeneration,
          ...(recoveryConfirmed ? { recoveryConfirmed: true as const } : {}) })
        if (active.current !== context) return
        if (!r.ok) {
          if (r.recoveryConfirmationRequired) { setRecoveryWarning(context); setError(null) }
          else if (!onCapabilityIssue(r.error)) showFailure(r)
          return
        }
        setRecoveryWarning(null)
        value = { context, ...r.value }
        setWire(value)
        setNameRequest(value.acknowledgement === 'name' ? value.request : null)
        if (value.share) setShare(value.share)
      }
      if (value.share?.accepted) return
      if (discordPasteTarget(value.token) === 'too-long') return
      const clipboardText = discordClipboardText(value.token)
      // Clipboard writes happen only for this deliberate Copy action.
      try {
        await navigator.clipboard.writeText(clipboardText)
      } catch {
        if (active.current !== context) return
        setError('Nothing was copied. Return to Ledger and choose Copy again.')
        return
      }
      if (active.current !== context) return
      if (value.share) {
        const marked = await window.api.authorHandoff({ action: 'share-copied', context, sessionIdentity,
          shareId: value.share.id, draftRevision: value.share.draftRevision })
        if (active.current !== context) return
        if (!marked.ok) { showFailure(marked); return }
        setShare(marked.value)
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not prepare the share.'
      if (active.current === context && !onCapabilityIssue(message)) setError(message)
    }
    finally { if (active.current === context) setBusy(false) }
  }
  if (!enabled) return null
  const complete = share?.status === 'complete'
  const accepted = share?.accepted === true
  const displayedName = accepted ? presentation.snapshot?.author.name ?? '' : selected?.name ?? (newName ? name : '')
  const displayedVerified = selected?.confirmed && (!accepted || displayedName === selected.name)
  const currentWire = wire?.context === context ? wire : null
  const pasteTarget = currentWire ? discordPasteTarget(currentWire.token) : null
  const canChoose = !target || target.state === 'ready'
  const shownCore = core && !needsEnchantV2(JSON.parse(core)[12]) && share?.core && JSON.parse(share.core)[0] === 8
    ? compatibleShareCore(core, false)
    : core && JSON.parse(core)[0] === 10 && share?.core && JSON.parse(share.core)[0] === 9
      ? compatibleShareCore(core, true, true, true)
      : core && JSON.parse(core)[0] === 10 && share?.core && JSON.parse(share.core)[0] === 10
        ? compatibleShareCore(core, true, true, true, true, !!JSON.parse(share.core)[12]?.originator_purchase, !!JSON.parse(share.core)[12]?.encounters?.rolls) : core
  const copy = shareCopyPresentation(share, shownCore, selected?.confirmed ? selected.name : name, target)
  const changed = copy.label === 'Copy updated share'
  const checking = share?.status === 'checking'
  const needsReview = share?.status === 'restore_review'
  const verifyName = complete && !!nameRequest && !selected?.confirmed && !storageRecovery
  const needsRecoveryConfirmation = recoveryWarning === context
  const showCopy = !accepted && !checking && !needsReview && !observationError && !storageRecovery && !needsRecoveryConfirmation
  const copyBlockReason = !canChoose ? (target?.state === 'acknowledged'
    ? 'This update was already submitted. Open the strategy and choose Continue strategy to prepare another share.'
    : 'Open the strategy and choose Continue strategy to confirm the saved target.')
    : blockReason ?? (pasteTarget === 'too-long' ? DISCORD_CODE_TOO_LONG
      : !destinationLoaded ? 'Preparing sharing…' : !sessionIdentity ? 'Loading the saved session…'
      : !core ? 'The share code could not be generated. Review the bot card preview.'
      : selected && !selected.confirmed ? 'Verify your public name before copying.'
      : !target && !selected && !newName ? 'Choose a public name before copying.' : null)
  const copyBlocked = !ready || copyBlockReason !== null
  const resultDescription = share?.operation.kind === 'evidence' ? 'Your run is on the strategy’s Discord card.'
    : share?.operation.kind === 'replace' ? 'Your strategy and its Discord card are updated.' : 'Your card is in Discord.'
  const fields = <Stack gap={6}>
    <Text fw={600} c="dimmed" style={{ fontSize: FONT.small, letterSpacing: '.08em' }}>POSTING AS</Text>
    <Group gap="xs" wrap="nowrap" align="center">
      <Combobox store={names} withinPortal={false} onOptionSubmit={value => {
        if (accepted || target || busy) return
        setSelection(value === '__new__' ? null : value); setNewName(value === '__new__'); names.closeDropdown()
      }}>
        <Combobox.Target withKeyboardNavigation={!accepted && !target && !busy}>
          <InputBase size="sm" aria-label="Posting as" style={{ flex: 1 }}
            styles={{ input: { background: COLOR.bgInset, color: COLOR.text } }}
            rightSectionPointerEvents="all"
            rightSectionWidth={displayedVerified ? 112 : 32}
            value={displayedName} maxLength={256} placeholder={newName ? 'Your public name' : 'Choose a saved name'}
            readOnly={!!selected || !newName || !!target || accepted} disabled={busy && !accepted}
            onChange={e => setName(e.currentTarget.value)}
            onClick={() => { if (!accepted && !target && !busy && (selected || !newName)) names.toggleDropdown() }}
            rightSection={<Group gap={5} wrap="nowrap">
              {displayedVerified && <Badge size="sm" color="green" variant="light" tt="none">Verified</Badge>}
              <ActionIcon size="sm" variant="subtle" aria-label="Choose a public name"
                disabled={!!target || busy || accepted} onClick={e => { e.stopPropagation(); names.toggleDropdown() }}>
                <Combobox.Chevron />
              </ActionIcon>
            </Group>} />
        </Combobox.Target>
        <Combobox.Dropdown styles={{ dropdown: { background: COLOR.bgInset } }}><Combobox.Options>
          {preferences.registrations.filter(r => r.confirmed).map(r => <Combobox.Option key={r.registrationId} value={r.registrationId}
            active={selection === r.registrationId} className="share-name-option">
            <Group gap={6} wrap="wrap"><Text size="xs" style={{ flex: 1 }}>{r.name}</Text>
              {preferences.defaultRegistrationId === r.registrationId && <Badge size="sm" color="gray" variant="light" tt="none">Default</Badge>}
              <Badge size="sm" color="green" variant="light" tt="none">Verified</Badge>
            </Group>
          </Combobox.Option>)}
          {preferences.registrations.some(r => r.confirmed) && <Divider my={4} color={COLOR.border} />}
          <Combobox.Option value="__new__" className="share-name-option" style={{ color: COLOR.accent }}>+ Use a new name</Combobox.Option>
        </Combobox.Options></Combobox.Dropdown>
      </Combobox>
      <ActionIcon size="lg" variant="default" aria-label="Public names" disabled={busy} onClick={() => onManage()}>
        <IconSettings size={16} />
      </ActionIcon>
    </Group>
    {!target && newName && !selected && !complete && <Stack gap={4} p="xs"
      style={{ background: COLOR.bgDeep, border: `1px solid ${COLOR.borderSoft}`, borderRadius: 6 }}>
      <Text size="xs" fw={600}>New names are verified once</Text>
      <Text size="xs" c="dimmed">After your first post, the bot sends a private code. Paste it here to save this name on this PC.</Text>
      <details><summary style={{ color: COLOR.accent, cursor: 'pointer', fontSize: FONT.small }}>What is stored</summary>
        <Text size="xs" c="dimmed" mt={6}>{PUBLIC_NAME_RETENTION_NOTICE}</Text>
        <Text size="xs" c="dimmed" mt={6}>{SHARE_STATUS_RETENTION_NOTICE}</Text>
        <Text size="xs" c="dimmed" mt={6}>People in the Discord channel can see who pastes a share before the bot removes it.</Text>
      </details>
    </Stack>}
    {selected && !selected.confirmed && <Group gap={4}>
      <Text size="xs" c="orange">This saved name needs verification.</Text>
      <Button size="compact-xs" variant="subtle" onClick={() => onManage('recover')}>Recover your name</Button>
    </Group>}
  </Stack>
  const completePanel = complete && <Stack gap={5} p="sm" role="status" align="center" style={{ background: COLOR.tintGreenBg, borderRadius: 6, textAlign: 'center' }}>
      <ShareStatusHeading icon={<IconCheck size={19} color={COLOR.profit} />} color={COLOR.profit}>{removalEnabled && share!.operation.kind === 'publication' ? 'Strategy shared' : shareStatusText(share!)}</ShareStatusHeading>
      <Text size="xs" c="dimmed" maw={300}>{verifiedHere ? `${verifiedHere} is verified on this PC.` : removalEnabled ? resultDescription : 'Your submission was confirmed.'}</Text>
    </Stack>
  return <Stack gap="xs">
    {fieldContainer && createPortal(fields, fieldContainer)}
    {visibleError && <Alert ref={errorElement} color="orange" p="xs" role="alert" title="Sharing needs attention">{visibleError}</Alert>}
    {storageRecovery && <ShareStorageRecovery key={context.generation} context={context} onBusyChange={setBusy}
      onRecovered={() => {
        if (active.current !== context) return
        setLoadedView(null); setWire(null); setShare(null); setNameRequest(null); setVerifiedHere(null)
        setError(null); setObservationError(null); setStorageRecovery(false); setRecoveryWarning(null)
        restoredNameFor.current = null; shownShareScope.current = null; windowPresentation.current = null
        setRecoveryGeneration(generation => generation + 1)
        onStorageRecovered()
      }} />}
    {needsRecoveryConfirmation && <Alert color="orange" p="sm" role="alert" title="Review this older session">
      <Stack gap="xs">
        <Text size="xs">This session is from before the recovery. If you already shared it, use Continue in the Strategy Browser. Share as new anyway?</Text>
        <Group gap="xs" justify="center">
          <Button size="xs" loading={busy} disabled={copyBlocked || pasteTarget === 'too-long'} onClick={() => void prepareAndCopy(true)}>Share as new anyway</Button>
          <Button size="xs" variant="subtle" c={COLOR.textDim} disabled={busy}
            onClick={() => { setRecoveryWarning(null); setError(null) }}>Back</Button>
        </Group>
      </Stack>
    </Alert>}
    {share && sessionIdentity && !storageRecovery && <AuthorOperationPanel context={context} share={share} sessionIdentity={sessionIdentity}
      onChange={setShare} onError={setObservationError}
      onStorageError={code => setStorageRecovery(code === 'damaged' || code === 'recovery_required')} observeOnly />}
    {observationError || storageRecovery ? null : complete ? removalEnabled === undefined || !ready || !sessionIdentity
      ? <Text size="sm" ta="center" role="status">Checking share status…</Text>
      : removalEnabled ? <ShareListingStatus key={context.generation + share.id}
      context={context} sessionIdentity={sessionIdentity} shareId={share.id} targetGeneration={targetGeneration}
      onReserved={() => {
        setLoadedView(null); setWire(null); setShare(null); windowPresentation.current = null
        setRecoveryGeneration(value => value + 1)
      }}>{completePanel}</ShareListingStatus> : completePanel : checking ? <Stack gap={5} p="sm" role="status" align="center" style={{ background: COLOR.tintGoldBg, borderRadius: 6, textAlign: 'center' }}>
      <ShareStatusHeading icon={<Loader size={19} color={COLOR.orange} />} color={COLOR.orange}>Checking share status…</ShareStatusHeading>
      <Text size="xs" c="dimmed" maw={300}>Can&apos;t reach the server right now. Retrying…</Text>
    </Stack> : needsReview ? <Alert color="orange" p="sm" role="status">{shareStatusText(share!)}</Alert>
      : accepted ? <Stack gap={5} p="sm" role="status" align="center" style={{ background: COLOR.bgHover, borderRadius: 6, textAlign: 'center' }}>
      <ShareStatusHeading icon={<Loader size={19} color={COLOR.accent} />}>Posted, updating Discord…</ShareStatusHeading>
      <Text size="xs" c="dimmed" maw={300}>This usually takes a few seconds.<br />You can close this window.</Text>
    </Stack> : changed ? <Stack gap={5} p="sm" role="status" align="center" style={{ background: COLOR.tintGoldBg, borderRadius: 6, textAlign: 'center' }}>
        <ShareStatusHeading icon={<IconAlertTriangle size={19} color={COLOR.orange} />} color={COLOR.orange}>Changed after copying</ShareStatusHeading>
        <Text size="xs" c="dimmed" maw={300}>Copy and post this version.<br />Already posted the old one? Use Continue to change it.</Text>
      </Stack> : copy.pasteHint && !error ? <Stack gap={5} p="sm" role="status" align="center" style={{ background: COLOR.bgHover, borderRadius: 6, textAlign: 'center' }}>
        <ShareStatusHeading icon={<IconCopy size={19} />}>Copied</ShareStatusHeading>
        <Text size="sm" maw={360}>{currentWire ? pasteTarget === 'command'
          ? 'Paste in the sharing channel. When Discord shows /wledger-share with its payload filled in, press Enter.'
          : 'Paste in the sharing channel and press Enter.' : 'Copy again to check where to paste this share.'}</Text>
      </Stack> : null}
    {showCopy && copyBlockReason && !visibleError && <Text size="sm" ta="center" role="status">
      {copyBlockReason === DISCORD_CODE_TOO_LONG && deferNotesAction
        ? <>This share code is over Discord&apos;s 6,000-character limit. Your notes can wait:{' '}{deferNotesAction}</>
        : copyBlockReason}
    </Text>}
    {showCopy && !canChoose && <Button size="xs" variant="light" onClick={() => {
      onClose()
      useUIStore.getState().requestPanel('strategy-browser')
    }}>Open Strategy Browser</Button>}
    {showCopy && currentWire && pasteTarget !== 'too-long' && <Text size="xs" c="dimmed" ta="center">
      Code to paste · {currentWire.token.length}/{pasteTarget === 'channel' ? DISCORD_MSG_LIMIT : DISCORD_SHARE_COMMAND_MAX} characters · {
        pasteTarget === 'command' ? 'Use /wledger-share.' : 'Fits in the sharing channel.'}
    </Text>}
    {showCopy && <Button size="sm" variant={changed ? 'filled' : copy.pasteHint ? 'default' : 'filled'}
      data-share-rechecking={!ready && copyBlockReason === null && !visibleError && !busy || undefined}
      styles={copy.pasteHint && !changed && !copyBlocked ? { root: { background: COLOR.bgInset } } : undefined}
      leftSection={copy.pasteHint ? undefined : <IconCopy size={17} />}
      disabled={copyBlocked || pasteTarget === 'too-long'}
      loading={busy} onClick={() => void prepareAndCopy()}>
      {error && currentWire ? 'Copy again' : copy.label === 'Copy to Discord' && legacyCostFormat ? 'Copy' : copy.label === 'Copy to Discord' && currentWire && pasteTarget === 'command' ? 'Copy for /wledger-share' : copy.label}
    </Button>}
    {verifyName && nameRequest &&
      <AuthorConfirmationPanel key={nameRequest.request_id} context={context} firstNameVerification
        expectedName={share?.author?.name ?? name}
        onAccepted={receipt => { const registration = receipt.registrations.find(r => r.name === (share?.author?.name ?? name));
          if (registration) { setVerifiedHere(registration.name); setSelection(registration.registration_id); setNewName(false) } }}
        request={nameRequest} action="confirmation" onCancel={onClose} />}
    {complete && !share?.archived && !target && !selected?.confirmed && !nameRequest && <Text size="xs" c="dimmed">
      <Button size="compact-xs" variant="subtle" onClick={() => onManage('recover')}>Recover your name</Button> to verify it on this PC.
    </Text>}
    <Button size="sm" variant={complete && !verifyName ? 'filled' : 'subtle'} c={complete && !verifyName ? undefined : COLOR.textDim} onClick={onClose}>Close</Button>
  </Stack>
}
