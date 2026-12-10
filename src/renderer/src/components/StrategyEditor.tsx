import { RunCostItems } from './RunCostItems'
import { itemCostPreview, recordedCostItems, itemName, type ItemDrafts } from '../utils/itemCostEditor'
import { Alert, Button, Checkbox, CopyButton, Group, Modal, MultiSelect, NumberInput, Table, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import type { SafeDetail, SafeRun } from '../../../shared/safeStrategy'
import type { EditorCapabilities, PreparedAuthorRequest } from '../../../shared/authorHandoff'
import { editRequestBytes, validStrategyTitle, validStrategyEdit, type StrategyEdit, type StrategyFields } from '../../../shared/strategyEdits'
import { safeStrategyReader } from '../utils/safeStrategyReader'
import { editorNotesMax, notesAllowanceText } from '../utils/editorNotesBudget'
import { editableCosts, sharedEnchantPrices } from '../utils/runCostEditor'
import { TAG_OPTIONS } from '../utils/strategyConstants'
import { authorCommandHelp } from '../utils/authorCommandHelp'
import { startAuthorPolling } from '../utils/authorPolling'
import { safeNumber } from '../utils/safeStrategyPresentation'
import { endedMessage, scheduledEnd, useLeagueSchedule } from '../utils/leagueSchedule'

interface Props {
  detail: SafeDetail; runs: SafeRun[] | null; features: EditorCapabilities
  canName: boolean; onName: () => void; close: () => void; saved: () => void
}

export function StrategyEditor({ detail, runs, features, canName, onName, close, saved }: Props) {
  const [searches, setSearches] = useState({ potential: detail.rare_regexes?.potential ?? '', keeper: detail.rare_regexes?.keeper ?? '' })
  const [title, setTitle] = useState(detail.title ?? ''), [notes, setNotes] = useState(detail.notes ?? '')
  const touchedNotes = useRef(false)
  useEffect(() => {
    if (!features.details || detail.notes || !detail.revision) return
    const ctrl = new AbortController()
    const revision = detail.revision
    void (async () => {
      const reply = await window.api.authorHandoff({ action: 'editor-notes', strategyId: detail.id })
      if (!reply.ok) throw new Error('Could not read the saved notes draft.')
      if (!reply.value || ctrl.signal.aborted) return
      // An intervening title or cost change preserves this draft. An explicit
      // notes edit, including removal, takes precedence over the local draft.
      if (revision > 1) {
        let before: number | undefined
        do {
          const page = await safeStrategyReader.changeHistory(detail.id, revision, ctrl.signal, before)
          if (page.entries.some(entry => entry.changes.some(change => change.field === 'notes'))) return
          before = page.next_before ?? undefined
        } while (before !== undefined && !ctrl.signal.aborted)
      }
      if (!ctrl.signal.aborted && !touchedNotes.current) setNotes(reply.value)
    })().catch(() => { if (!ctrl.signal.aborted) setError('Could not read the saved notes draft.') })
    return () => ctrl.abort()
  }, [features.details, detail.id, detail.notes, detail.revision])
  const [tags, setTags] = useState(detail.tags)
  const [mode, setMode] = useState<'details' | 'costs' | 'remove'>('details')
  const [selected, setSelected] = useState<number[]>([])
  const [drafts, setDrafts] = useState<Record<number, Record<string, number | string>>>({})
  const [missingMapPrices, setMissingMapPrices] = useState<Record<number, string | number | undefined>>({})
  const [editTotals,setEditTotals] = useState<Record<number,boolean>>({})
  const [editThreads,setEditThreads] = useState<Record<number,boolean>>({})
  const [itemDrafts,setItemDrafts] = useState<Record<number,ItemDrafts>>({})
  function changeItem(run:number,key:string,field:'quantity'|'price',value:string|number) {
    setItemDrafts(prev=>({...prev,[run]:{...prev[run],[key]:{...prev[run]?.[key],[field]:value}}}))
  }
  const [applyAll, setApplyAll] = useState(false)
  const [error,setError] = useState(''), [busy,setBusy] = useState(false)
  const [request,setRequest] = useState<PreparedAuthorRequest | null>(null)
  const [context] = useState(() => ({ sessionId: 'strategy:' + detail.id, generation: crypto.randomUUID() }))
  const mounted = useRef(true)
  const onSaved = useRef(saved)
  onSaved.current = saved
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; void window.api.authorHandoff({ action: 'activate', context: null }) }
  }, [])
  useEffect(() => {
    if (!request) return
    let current = true
    const poll = startAuthorPolling(async () => {
      const result = await window.api.authorHandoff({ action: 'status', context, requestId: request.request_id })
      if (!current) return false
      if (!result.ok) { setError(result.error); return !result.terminal }
      const outcome = result.value.outcome
      if (outcome && 'strategy_id' in outcome && outcome.strategy_id === detail.id &&
        ['edited','corrected','removed'].includes(outcome.status)) { onSaved.current(); return false }
      if (['cancelled','expired','consumed'].includes(result.value.status)) {
        setError('This request has ended. Close the editor and try again.'); return false
      }
      return true
    }, () => { if (current) setError('Couldn’t confirm the strategy’s status.') })
    return () => { current = false; poll.stop() }
  }, [request,context,detail.id])
  const revision = { strategy_id: detail.id, revision: detail.revision ?? 0 }
  const fields: StrategyFields = {}
  const editedTitle = title.replace(/^ +| +$/g, '')
  if (editedTitle !== (detail.title ?? '')) fields.title = editedTitle
  for (const key of ['potential', 'keeper'] as const) {
    if (detail.rare_regexes && searches[key].trim() !== (detail.rare_regexes[key] ?? '')) fields[`${key}_regex`] = searches[key].trim() || null
  }
  if (notes.trim() !== (detail.notes ?? '')) fields.notes = notes.trim()
  if (JSON.stringify(tags) !== JSON.stringify(detail.tags)) fields.tags = tags
  const eligible = runs?.filter(r => editableCosts(r).length) ?? []
  const chosen = eligible.filter(r => runs?.length === 1 || selected.includes(r.ordinal))
  const commonPrices = sharedEnchantPrices(chosen)
  const sharingPrices = applyAll && commonPrices.length > 0
  const notesMax = editorNotesMax(detail, runs?.[0], title, tags)
  let validation = ''
  const rowsFor = (run:SafeRun) => features.itemCosts ? recordedCostItems(run,detail.setup.atlas.url) : []
  let previews:ReturnType<typeof itemCostPreview>[] = []
  try { previews = chosen.map(run=>itemCostPreview(run,rowsFor(run),itemDrafts[run.ordinal] ?? {},drafts[run.ordinal] ?? {},
    editTotals[run.ordinal] ? undefined : missingMapPrices[run.ordinal] ?? '',!!editThreads[run.ordinal],features.chiselCosts)) }
  catch (e) { validation = (e as Error).message }
  const edit: StrategyEdit = mode === 'remove' ? { kind: 'author_remove', intent: revision } : mode === 'details'
    ? { kind: 'edit_strategy_details', intent: { ...revision, fields } }
    : { kind: 'correct_run_costs', intent: { ...revision, runs: previews.filter(p => p.changed).map(p => p.correction) } }
  if (mode === 'details' && fields.title !== undefined && !validStrategyTitle(fields.title)) validation = 'Use a single-line title of up to 80 characters without control or direction characters.'
  if (mode === 'details' && notes.length > 4000) validation = 'Notes exceed the 4,000-character limit.'
  if (editRequestBytes(edit) > 8192) validation = 'The request exceeds the 8 KiB limit.'
  async function submit() {
    if (busy || validation || !validStrategyEdit(edit)) return
    setBusy(true); setError('')
    try {
      const a = await window.api.authorHandoff({ action: 'activate', context })
      if (!mounted.current) return
      if (!a.ok) throw Error(a.error)
      const r = await window.api.authorHandoff({ action: 'prepare', context, operation: edit })
      if (!mounted.current) return
      if (!r.ok) throw Error(r.error)
      setRequest(r.value)
    } catch (e) { if (mounted.current) setError((e as Error).message) }
    finally { if (mounted.current) setBusy(false) }
  }
  function changeCost(affected: SafeRun[], key: string, value: string | number) {
    setDrafts(prev => {
      const next = { ...prev }
      for (const r of affected) next[r.ordinal] = { ...next[r.ordinal], [key]: value }
      return next
    })
  }
  useLeagueSchedule()
  if (detail.league && scheduledEnd(detail.league)) return <Modal opened onClose={close} title="Edit strategy">
    <Stack><Alert color="gray">{endedMessage(detail.league)}</Alert>
      {canName && detail.attribution === null && <Button onClick={() => { close(); onName() }}>Name this strategy</Button>}
      <Button variant="default" onClick={close}>Close</Button>
    </Stack>
  </Modal>
  return <Modal opened onClose={close} title="Edit strategy" size="lg">
    <Stack gap="sm">
      <Text fw={600}>{detail.title || 'Untitled strategy'} · Revision {detail.revision}</Text>
      {request ? <>
        <Text size="sm">{authorCommandHelp('preview')}</Text>
        <CopyButton value={request.request_id}>{({ copied,copy }) => <Button onClick={copy}>{copied ? 'Request copied' : 'Copy request ID'}</Button>}</CopyButton>
      </> : mode === 'remove' ? <>
        <Text fw={700}>Remove my strategy?</Text>
        <Text size="sm">This removes the listing from the website and Strategy Browser and deletes its Discord card. Sharing again requires the original saved session and creates a new listing. Votes do not carry over.</Text>
        <Group><Button variant="default" onClick={() => setMode('details')}>Cancel</Button><Button color="red" loading={busy} onClick={submit}>Confirm in Discord</Button></Group>
      </> : <>
        <Group>{features.details && <Button variant={mode === 'details' ? 'light' : 'subtle'} onClick={() => setMode('details')}>Strategy details</Button>}
          {features.corrections && <Button variant={mode === 'costs' ? 'light' : 'subtle'} onClick={() => setMode('costs')}>Run costs</Button>}</Group>
        {mode === 'details' && features.details && <>
          <TextInput label="Title" maxLength={80} value={title} onChange={e => setTitle(e.currentTarget.value)} />
          <MultiSelect searchable label="Tags" maxValues={24} data={[...TAG_OPTIONS.filter(t => t.value),
            ...detail.tags.filter(tag => !TAG_OPTIONS.some(t => t.value === tag)).map(value => ({ value, label:value }))]}
            value={tags} onChange={setTags} />
          {detail.rare_regexes && (['potential','keeper'] as const).map(key =>
            <TextInput key={key} label={key === 'potential' ? 'Potential regex' : 'Keeper regex'} maxLength={250}
              description="Clear to remove this search." value={searches[key]}
              onChange={event => setSearches({...searches,[key]:event.currentTarget.value})} />)}
          <Textarea label="Notes" autosize minRows={3} maxRows={10} value={notes} onChange={e => { touchedNotes.current = true; setNotes(e.currentTarget.value) }}
            description={notes.length.toLocaleString('en-US') + ' / 4,000 characters'} />
          <Text size="xs" c="dimmed">{notesMax === null ? 'The app and website show your full notes. Discord shows as much as fits.' : notesAllowanceText(notesMax, notes.length, true)}</Text>
        </>}
        {mode === 'costs' && features.corrections && <>
          {!runs ? <Text size="sm">Loading run evidence…</Text> : !eligible.length && <Text size="sm">No eligible run costs were recorded.</Text>}
          {!!runs && runs.length > 1 && <Stack gap="xs">{eligible.map(r => <Checkbox key={r.ordinal} checked={selected.includes(r.ordinal)}
            label={'Run ' + r.ordinal + ' · ' + (r.contributed_on ?? 'Date unrecorded') + ' · ' + r.observed.map_count + ' maps'}
            onChange={e => setSelected(e.currentTarget.checked ? [...selected,r.ordinal] : selected.filter(n => n !== r.ordinal))} />)}</Stack>}
          {commonPrices.length > 0 && <Checkbox label="Apply the same enchant price to selected runs" checked={sharingPrices} onChange={e => setApplyAll(e.currentTarget.checked)} />}
          {sharingPrices && commonPrices.map(f => {
            const values = chosen.map(r => drafts[r.ordinal]?.[f.key] ?? editableCosts(r).find(field => field.key === f.key)!.amount)
            return <NumberInput key={f.key} label={f.label.split(' · ')[0] + ' · selected runs'} suffix={f.unit} min={0}
              placeholder="Different prices" value={values.every(v => v === values[0]) ? values[0] : ''}
              onChange={value => changeCost(chosen, f.key, value)} />
          })}
          {chosen.map(r=>{
            const rows = rowsFor(r), threads=rows.filter(row=>row.kind==='thread'), advanced=rows.filter(row=>row.kind!=='thread')
            const values=itemDrafts[r.ordinal] ?? {}, edits=drafts[r.ordinal] ?? {}
            const change=(key:string,field:'quantity'|'price',v:number|string)=>changeItem(r.ordinal,key,field,v)
            return <Stack key={r.ordinal} gap="xs">
              <Text fw={600}>Run {r.ordinal} · {r.observed.map_count} maps</Text>
              <Group justify="space-between"><Text size="sm" fw={600}>{editTotals[r.ordinal]?'Edit map and rolling total':'Add missing map cost'}</Text>
                <Button variant="subtle" size="compact-xs" onClick={()=>setEditTotals(prev=>({...prev,[r.ordinal]:!prev[r.ordinal]}))}>
                  {editTotals[r.ordinal]?'Add missing map cost':'Edit map and rolling total'}</Button></Group>
              {editTotals[r.ordinal] ? <NumberInput label="Base map + rolling costs" min={0} suffix="c" value={edits.map_and_rolling_chaos ?? r.cost_split!.map_and_rolling_chaos}
                onChange={v=>changeCost([r],'map_and_rolling_chaos',v)} /> :
                <NumberInput label="Price per map" aria-label="Price per map" min={0} suffix="c" value={missingMapPrices[r.ordinal] ?? ''}
                  onChange={v=>setMissingMapPrices(prev=>({...prev,[r.ordinal]:v}))} />}
              <Group justify="space-between"><Text size="sm" fw={600}>Threads</Text>
                {!!threads.length && <Button variant="subtle" size="compact-xs" onClick={()=>setEditThreads(prev=>({...prev,[r.ordinal]:!prev[r.ordinal]}))}>
                  {editThreads[r.ordinal]?'Edit unit prices':'Edit Thread total'}</Button>}</Group>
              {threads.length && !editThreads[r.ordinal] ? <>
                <RunCostItems rows={threads} drafts={values} change={change} threads />
                {!!threads[0].saving && <Text size="xs" c="dimmed">Includes {Math.round(100*threads[0].saving)}% Atlas savings</Text>}
              </> : <NumberInput label="Thread total" min={0} suffix="c" value={edits.threads_after_savings_chaos ?? r.cost_split!.threads_after_savings_chaos}
                onChange={v=>changeCost([r],'threads_after_savings_chaos',v)} />}
              {!editTotals[r.ordinal] && <RunCostItems rows={advanced} drafts={values} change={change} />}
              {editableCosts(r,features.chiselCosts).filter(f=>f.key!=='map_and_rolling_chaos' && f.key!=='threads_after_savings_chaos' &&
                !(sharingPrices && commonPrices.some(shared=>shared.key===f.key))).map(f=><NumberInput key={f.key} label={f.label} suffix={f.unit} min={0}
                  value={edits[f.key] ?? f.amount} onChange={v=>changeCost([r],f.key,v)} />)}
            </Stack>
          })}
          {previews.filter(p=>p.changed).map(p=>{
            const chisel = p.correction.chisel_price === undefined ? undefined : p.run.chisel_quote
            const exact = (n:number|null,unit:string) => n === null ? '–' : n.toLocaleString('en-US',{maximumSignificantDigits:15})+unit
            function row(name:string,before:number|null,after:number|null,unit='c',bold=false) {
              return <Table.Tr key={name} fw={bold?600:undefined}><Table.Td>{name}</Table.Td><Table.Td ta="right">{chisel ? exact(before,unit) : safeNumber(before,unit)}</Table.Td><Table.Td ta="right">{chisel ? exact(after,unit) : safeNumber(after,unit)}</Table.Td></Table.Tr>
            }
            return <Table key={p.run.ordinal} aria-label={'Cost comparison for Run '+p.run.ordinal} verticalSpacing={5} horizontalSpacing="xs" style={{fontVariantNumeric:'tabular-nums'}}>
              <Table.Thead><Table.Tr><Table.Th>Run {p.run.ordinal} · {p.run.observed.map_count} maps</Table.Th><Table.Th ta="right">Recorded</Table.Th><Table.Th ta="right">Corrected</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{editableCosts(p.run,features.chiselCosts).map(f=>{
                const map=f.key==='map_and_rolling_chaos', thread=f.key==='threads_after_savings_chaos'
                const items=p.changedItems.filter(i=>map?i.kind!=='thread':thread && i.kind==='thread')
                if (!(f.key in p.totals) || (p.totals[f.key]===f.amount && !items.length && !(map && p.added))) return null
                return [row(map?'Base map + rolling costs':thread?'Threads':f.label,f.amount,p.totals[f.key],f.unit),
                  map && p.added>0 && (items.length>0 || f.amount!==0) ? row('↳ Added map cost · '+p.run.observed.map_count+' maps',0,p.added) : null,
                  ...items.map(item=><Table.Tr key={item.key}><Table.Td>↳ {itemName(item)}</Table.Td><Table.Td ta="right">{safeNumber(item.before,'c')}</Table.Td><Table.Td ta="right">{safeNumber(item.after,'c')}</Table.Td></Table.Tr>)]
              })}
                {p.run.chisel_rows && p.correction.chisel_prices?.length ? row('Chisel spend',
                  p.run.chisel_rows.reduce((sum,r)=>sum+r.price*r.maps/(r.split?2:1),0),
                  p.run.chisel_rows.reduce((sum,r)=>sum+(p.correction.chisel_prices?.find(change=>change.name===r.name)?.price ?? r.price)*r.maps/(r.split?2:1),0)) : null}
                {chisel && row('Chisel spend',chisel.price*chisel.maps/(chisel.split?2:1),p.correction.chisel_price!*chisel.maps/(chisel.split?2:1))}
                {row('Investment',p.run.economics.total_invest_chaos,p.investment,'c',true)}
                {row('Net profit',p.run.economics.net_profit_chaos,p.net,'c',true)}
              </Table.Tbody>
            </Table>
          })}
          {chosen.length > 1 && previews.some(p => p.changed) && <Text size="sm">Strategy net profit {safeNumber(detail.economics.net_profit_chaos,'c')} → {safeNumber(detail.economics.net_profit_chaos === null ? null : detail.economics.net_profit_chaos - previews.reduce((sum,p) => sum + p.delta,0),'c')}</Text>}
        </>}
        {(mode === 'details' ? features.details : features.corrections) && <Button disabled={!!validation || !validStrategyEdit(edit)} loading={busy} onClick={submit}>Confirm in Discord</Button>}
        {canName && <Button variant="default" onClick={() => { close(); onName() }}>{detail.attribution === null ? 'Name this strategy' : 'Manage attribution'}</Button>}
        {features.removal && <Button color="red" variant="subtle" onClick={() => setMode('remove')}>Remove my strategy</Button>}
      </>}
      {(validation || error) && <Alert color="red">{validation || error}</Alert>}
    </Stack>
  </Modal>
}
