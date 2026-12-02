import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { SafeStrategyReader as PublicApi } from '../utils/safeStrategyReader'
import type { Change, ChangeHistory, HistoryEntry } from '../utils/strategyChangeHistory';
import { displayCost, latestCorrection } from '../utils/strategyChangeHistory';
import { COLOR } from '../utils/uiTokens'
import { Tooltip } from '@mantine/core'
import type { SafeDetail as StrategyDetail } from '../../../shared/safeStrategy'
import { fullTagBadge as label } from '../utils/strategyConstants'

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const amount = new Intl.NumberFormat('en', { maximumSignificantDigits: 15 });
function CorrectionMarker({ history, api, strategy, button }: {
  history: ChangeHistory; api: PublicApi; strategy: StrategyDetail; button: React.ReactElement;
}) {
  const [visible, setVisible] = useState(false);
  const [prior, setPrior] = useState<HistoryEntry | null>(null);
  const [failed, setFailed] = useState(false);
  const entry = history.entries.find(row => row.kind === 'cost') ?? prior;
  useEffect(() => {
    if (!visible || entry || strategy.revision == null) return;
    const revision = strategy.revision;
    const ctrl = new AbortController();
    void latestCorrection(history, before => api.changeHistory(strategy.id, revision, ctrl.signal, before))
      .then(result => { if (!ctrl.signal.aborted) { setPrior(result); setFailed(!result); } })
      .catch(() => { if (!ctrl.signal.aborted) setFailed(true); });
    return () => ctrl.abort();
  }, [visible, history, api, entry, strategy.id, strategy.revision]);

  const change = entry?.changes[0];
  const cost = change && 'ordinal' in change ? displayCost(change) : null;
  const more = (entry?.changes.length ?? 0) - 1;
  const preview = <div className="strategy-correction-preview">
      <strong>Latest correction</strong>
      {cost && change && 'ordinal' in change ? <>
        <span>{((strategy.coverage.run_count ?? 0) > 1 || change.ordinal > 1) && `Run ${change.ordinal} · `}
          {cost.name} · {cost.before} → {cost.after}{change.field === 'enchant_price' && ' each'}</span>
        {more > 0 && <small>+{more} more {more === 1 ? 'change' : 'changes'}</small>}
      </> : <span>{failed ? 'Preview unavailable' : 'Loading…'}</span>}
  </div>
  return <Tooltip color={COLOR.bgRaised} styles={{ tooltip: { color: COLOR.textSoft, border: `1px solid ${COLOR.borderSoft}` } }} label={preview} position="bottom" opened={visible} multiline>
    <span onMouseEnter={() => setVisible(true)} onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)} onBlur={() => setVisible(false)}
      onKeyDown={e => { if (e.key === 'Escape') setVisible(false) }}>{button}</span>
  </Tooltip>

}

function ChangeRow({ change }: { change: Change }) {
  if (change.field === 'notes') return <tr><th scope="row" colSpan={3}>Notes edited</th></tr>;
  if (change.field === 'title' || change.field === 'tags') {
    const display = (value: string | string[]) => Array.isArray(value) ? value.map(label).join(', ') || 'None' : value || 'Untitled';
    return <tr><th scope="row">{change.field === 'title' ? 'Title' : 'Tags'}</th>
      <td>{display(change.before)}</td><td>{display(change.after)}</td></tr>;
  }
  const { name, before, after } = displayCost(change);
  const enchant = change.field === 'enchant_price';
  return <tr><th scope="row">Run {change.ordinal}</th><td>{name}{enchant && ` price · ${change.used} ${change.used === 1 ? 'map' : 'maps'}`}</td>
    <td>{before}{enchant && ' each'}</td><td>{after}{enchant && ' each'}</td></tr>;
}

function Revision({ entry, latest }: { entry: HistoryEntry; latest: boolean }) {
  const cost = entry.kind === 'cost';
  const notesOnly = entry.changes.every(change => change.field === 'notes');
  return <details className="strategy-revision" open={latest}>
    <summary><time dateTime={entry.created_at}>{date.format(new Date(entry.created_at))}</time>
      {' · Revision '}{entry.revision}{' · '}{cost ? 'Costs corrected' : 'Strategy edited'}</summary>
    {notesOnly ? <p>Notes edited</p> : <table className={cost ? 'strategy-cost-history' : undefined}>
      <thead><tr>{cost && <th>Run</th>}<th>{cost ? 'Changed cost' : 'Field'}</th><th>Before</th><th>After</th></tr></thead>
      <tbody>{entry.changes.map((change, i) => <ChangeRow key={i} change={change} />)}</tbody>
    </table>}
    {cost && entry.before_net_chaos != null && entry.after_net_chaos != null &&
      <p>Strategy net profit <strong>{amount.format(entry.before_net_chaos)}c → {amount.format(entry.after_net_chaos)}c</strong></p>}
  </details>;
}

export function StrategyHistory({ api, strategy, children }: {
  api?: PublicApi; strategy: StrategyDetail; children: (marker: ReactNode) => ReactNode;
}) {
  const [history, setHistory] = useState<ChangeHistory | null>(null);
  const [open, setOpen] = useState(false);
  const [moreState, setMoreState] = useState<'idle' | 'loading' | 'error'>('idle');
  const lifetime = useRef<AbortController | null>(null);
  const panel = useId();
  useEffect(() => {
    if (!api || strategy.scope !== 'current' || strategy.revision == null) return;
    const ctrl = new AbortController();
    lifetime.current = ctrl;
    void api.changeHistory(strategy.id, strategy.revision, ctrl.signal).then(result => {
      if (!ctrl.signal.aborted) setHistory(result);
    }).catch(() => { /* History is optional on older servers. */ });
    return () => { ctrl.abort(); lifetime.current = null; };
  }, [api, strategy.id, strategy.scope, strategy.revision]);

  async function older() {
    const signal = lifetime.current?.signal;
    if (!api || strategy.revision == null || !history?.next_before || !signal || moreState === 'loading') return;
    setMoreState('loading');
    try {
      const next = await api.changeHistory(strategy.id, strategy.revision, signal, history.next_before);
      if (signal.aborted) return;
      setHistory({ ...history, entries: [...history.entries, ...next.entries], next_before: next.next_before });
      setMoreState('idle');
    } catch { if (!signal.aborted) setMoreState('error'); }
  }

  if (!history?.entries.length) return children(null);
  const marker = <button className="strategy-history-marker" aria-label={(history.corrected ? 'Corrected' : 'Edited') + ', change history'}
    aria-controls={panel} aria-expanded={open} onClick={() => setOpen(!open)}>{history.corrected ? 'Corrected' : 'Edited'}</button>;
  return <>{children(history.corrected && api
    ? <CorrectionMarker history={history} api={api} strategy={strategy} button={marker} /> : marker)}
    <section className="strategy-history wl-section" aria-label="Change history">
      <button className="strategy-history-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={panel}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span> Change history
      </button>
      <div id={panel} hidden={!open}>
        {history.entries.map((entry, i) => <Revision entry={entry} latest={i === 0} key={entry.revision} />)}
        {history.next_before !== null && <button className="text-button" disabled={moreState === 'loading'} onClick={() => void older()}>
          {moreState === 'loading' ? 'Loading…' : moreState === 'error' ? 'Retry loading older changes' : 'Show older changes'}</button>}
      </div>
    </section>
  </>;
}
