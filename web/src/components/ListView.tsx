import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { STATUSES, STATUS_LABEL, Task } from '../types';
import { convert, fmtMoney, formatDate, isRecurring, sortTasks } from '../logic';
import Filters, { applyFilter, emptyFilter, FilterValue } from './Filters';
import { DueBadge, PriorityBadge, SubProgress } from './TaskCard';
import { usePersisted } from './Board';
import { Icon } from './Icon';

type Sort = 'priority' | 'recent' | 'area' | 'cost';
const PAGE = 80;

export default function ListView() {
  const { state, openTask } = useStore();
  const [filter, setFilter] = usePersisted<FilterValue>('list-filter', emptyFilter);
  const [prefs, setPrefs] = usePersisted<{ status: string; sort: Sort }>('list-prefs', { status: 'open', sort: 'priority' });
  const [limit, setLimit] = useState(PAGE);

  const subsByParent = useMemo(() => {
    const m = new Map<number, Task[]>();
    for (const t of state.tasks) if (t.parent_id) m.set(t.parent_id, [...(m.get(t.parent_id) || []), t]);
    return m;
  }, [state.tasks]);

  const rows = useMemo(() => {
    let r = applyFilter(state.tasks.filter((t) => !t.parent_id), filter);
    if (prefs.status === 'open') r = r.filter((t) => t.status !== 'done');
    else if (prefs.status) r = r.filter((t) => t.status === prefs.status);
    switch (prefs.sort) {
      case 'priority': return sortTasks(r, state.meters);
      case 'recent': return r.sort((a, b) => (b.completed_at || b.updated_at).localeCompare(a.completed_at || a.updated_at));
      case 'area': return r.sort((a, b) => a.area.localeCompare(b.area, 'he') || a.priority - b.priority);
      case 'cost': {
        const ils = (t: Task) => (t.cost == null ? -1 : convert(t.cost, t.currency, 'ILS', state.settings));
        return r.sort((a, b) => ils(b) - ils(a));
      }
    }
  }, [state, filter, prefs]);

  const totalCost = rows.reduce((s, t) => s + (t.cost ? convert(t.cost, t.currency, 'ILS', state.settings) : 0), 0);
  const mixed = new Set(rows.filter((t) => t.cost).map((t) => t.currency)).size > 1;

  return (
    <div className="list-wrap">
      <Filters value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE); }}>
        <select value={prefs.status} onChange={(e) => setPrefs({ ...prefs, status: e.target.value })} aria-label="סטטוס"
          className={prefs.status ? 'on' : ''}>
          <option value="open">פתוחות</option>
          <option value="">כל הסטטוסים</option>
          {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select value={prefs.sort} onChange={(e) => setPrefs({ ...prefs, sort: e.target.value as Sort })} aria-label="מיון">
          <option value="priority">מיון: עדיפות</option>
          <option value="recent">מיון: עדכני</option>
          <option value="area">מיון: מדור</option>
          <option value="cost">מיון: עלות</option>
        </select>
      </Filters>
      <div className="list-summary muted small">
        {rows.length} משימות{totalCost > 0 && <> · סה״כ עלות {fmtMoney(Math.round(totalCost))}{mixed && ` (€1 = ₪${state.settings.eur_rate})`}</>}
      </div>
      <div className="list">
        <div className="list-row list-head">
          <span>משימה</span><span>סטטוס</span><span>עדיפות</span><span>מדור</span><span>סוג</span><span>תאריך</span><span>עלות</span>
        </div>
        {rows.slice(0, limit).map((t) => (
          <button key={t.id} className={`list-row prio-edge-${t.priority}`} onClick={() => openTask(t.id)}>
            <span className="title">
              {isRecurring(t) && <Icon name="repeat" size={13} />}
              {t.title}
              <SubProgress subs={subsByParent.get(t.id) || []} />
            </span>
            <span><span className={`status-pill st-${t.status}`}>{STATUS_LABEL[t.status]}</span></span>
            <span><PriorityBadge p={t.priority} /></span>
            <span className="cell-area">{t.area}</span>
            <span className="cell-type muted">{t.type}</span>
            <span className="cell-date">{t.status === 'done' ? <span className="muted">{formatDate(t.completed_at)}</span> : <DueBadge task={t} />}</span>
            <span className="cell-cost muted">{t.cost != null ? fmtMoney(t.cost, t.currency) : ''}</span>
          </button>
        ))}
        {!rows.length && <p className="empty">לא נמצאו משימות</p>}
      </div>
      {rows.length > limit && (
        <button className="btn block" onClick={() => setLimit(limit + PAGE)}>הצג עוד ({rows.length - limit})</button>
      )}
    </div>
  );
}
