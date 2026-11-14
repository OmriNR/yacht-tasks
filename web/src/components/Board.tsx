import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { STATUSES, Status, Task } from '../types';
import { daysUntil, needsAttention, sortTasks } from '../logic';
import { api } from '../api';
import TaskCard from './TaskCard';
import Filters, { applyFilter, emptyFilter, FilterValue } from './Filters';

const DONE_DAYS = 30;

function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? { ...initial, ...JSON.parse(s) } : initial;
    } catch {
      return initial;
    }
  });
  return [v, (nv: T) => {
    setV(nv);
    try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* ignore */ }
  }];
}
export { usePersisted };

export default function Board() {
  const { state, run } = useStore();
  const [filter, setFilter] = usePersisted<FilterValue>('board-filter', emptyFilter);
  const [mobileCol, setMobileCol] = useState<Status>('new');
  const [showAllDone, setShowAllDone] = useState(false);
  const [dragOver, setDragOver] = useState<Status | null>(null);

  const subsByParent = useMemo(() => {
    const m = new Map<number, Task[]>();
    for (const t of state.tasks) if (t.parent_id) m.set(t.parent_id, [...(m.get(t.parent_id) || []), t]);
    return m;
  }, [state.tasks]);

  const columns = useMemo(() => {
    const top = applyFilter(state.tasks.filter((t) => !t.parent_id), filter);
    const cols: Record<Status, Task[]> = { new: [], in_progress: [], done: [] };
    let hiddenDone = 0;
    for (const t of top) {
      if (t.status === 'done') {
        if (!showAllDone && (!t.completed_at || daysUntil(t.completed_at) < -DONE_DAYS)) { hiddenDone++; continue; }
        cols.done.push(t);
      } else if (needsAttention(t, state.meters)) {
        cols[t.status].push(t);
      }
    }
    cols.new = sortTasks(cols.new, state.meters);
    cols.in_progress = sortTasks(cols.in_progress, state.meters);
    cols.done.sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || '') || b.id - a.id);
    return { cols, hiddenDone };
  }, [state, filter, showAllDone]);

  const drop = (status: Status) => (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    const id = Number(e.dataTransfer.getData('text/task'));
    const t = state.tasks.find((x) => x.id === id);
    if (t && t.status !== status) {
      run(() => api.updateTask(id, { status }), status === 'done' ? 'כל הכבוד! המשימה הושלמה' : undefined);
    }
  };

  return (
    <div className="board-wrap">
      <Filters value={filter} onChange={setFilter} />
      <div className="col-tabs">
        {STATUSES.map((s) => (
          <button key={s.key} className={mobileCol === s.key ? 'active' : ''} onClick={() => setMobileCol(s.key)}>
            {s.label} <span className="count">{columns.cols[s.key].length}</span>
          </button>
        ))}
      </div>
      <div className="board">
        {STATUSES.map((s) => (
          <section
            key={s.key}
            className={`column col-${s.key} ${mobileCol === s.key ? 'mobile-active' : ''} ${dragOver === s.key ? 'drag-over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(s.key); }}
            onDragLeave={() => setDragOver(null)}
            onDrop={drop(s.key)}
          >
            <h3 className="col-head">
              <span className={`dot st-${s.key}`} />
              {s.label}
              <span className="count">{columns.cols[s.key].length}</span>
            </h3>
            <div className="col-body">
              {columns.cols[s.key].map((t) => (
                <TaskCard key={t.id} task={t} subs={subsByParent.get(t.id) || []} draggable />
              ))}
              {!columns.cols[s.key].length && <p className="empty">אין משימות כאן</p>}
              {s.key === 'done' && (columns.hiddenDone > 0 || showAllDone) && (
                <button className="btn link block" onClick={() => setShowAllDone(!showAllDone)}>
                  {showAllDone ? `הצג רק ${DONE_DAYS} ימים אחרונים` : `הצג עוד ${columns.hiddenDone} משימות ישנות`}
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
