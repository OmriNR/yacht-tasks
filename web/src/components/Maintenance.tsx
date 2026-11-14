import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { HOURS, NM, RecEvent, Task } from '../types';
import { dueInfo, DueState, fmtNum, formatDate, isRecurring, recurrenceLabel } from '../logic';
import { api } from '../api';
import { Icon } from './Icon';
import { MeterDialog } from './Header';
import { searchMatch } from '../logic';

const GROUPS: { key: string; title: string; hint?: string }[] = [
  { key: 'overdue', title: 'באיחור' },
  { key: 'soon', title: 'בקרוב', hint: 'ב-30 הימים / 25 שעות המנוע / 100 המיילים הקרובים' },
  { key: 'unknown', title: 'חסר מידע', hint: 'צריך לעדכן קריאת מונה או לפתוח את המשימה ולהזין מתי היא הבאה' },
  { key: 'presail', title: 'לפני כל הפלגה' },
  { key: 'haulout', title: 'בהוצאה הבאה למספנה' },
  { key: 'ok', title: 'מתוכנן' },
  { key: 'asneeded', title: 'לפי הצורך' },
];

export default function Maintenance() {
  const { state, run, openTask } = useStore();
  const [q, setQ] = useState('');
  const [meter, setMeter] = useState<'engine_hours' | 'nm' | null>(null);

  const { groups, lastDone } = useMemo(() => {
    const open = state.tasks.filter((t) => !t.parent_id && isRecurring(t) && t.status !== 'done' && searchMatch(t, q));
    const lastDone = new Map<string, Task>();
    for (const t of state.tasks) {
      if (t.series_id && t.status === 'done') {
        const prev = lastDone.get(t.series_id);
        if (!prev || (t.completed_at || '') > (prev.completed_at || '')) lastDone.set(t.series_id, t);
      }
    }
    const groups: Record<string, Task[]> = {};
    for (const t of open) {
      const d = dueInfo(t, state.meters);
      const key = t.status === 'in_progress' ? 'soon' : d.state === 'event' ? (t.rec_event as RecEvent) : d.state === 'none' ? 'ok' : d.state;
      (groups[key] ||= []).push(t);
    }
    const order: Record<DueState, number> = { overdue: 0, soon: 1, unknown: 2, ok: 3, event: 4, none: 5 };
    for (const k in groups) {
      groups[k].sort((a, b) => {
        const da = dueInfo(a, state.meters), db = dueInfo(b, state.meters);
        return order[da.state] - order[db.state]
          || (a.due_date || '9999').localeCompare(b.due_date || '9999')
          || a.priority - b.priority;
      });
    }
    return { groups, lastDone };
  }, [state, q]);

  const complete = (t: Task) => run(() => api.updateTask(t.id, { status: 'done' }), 'בוצע ✓ — המועד הבא נקבע');
  const completeAll = async (tasks: Task[]) => {
    if (!confirm(`לסמן ${tasks.length} משימות כבוצעו?`)) return;
    await run(async () => {
      for (const t of tasks) await api.updateTask(t.id, { status: 'done' });
    }, 'כל הרשימה סומנה כבוצעה');
  };

  const m = state.meters;
  const needsHours = state.tasks.some((t) => t.rec_hours && t.status !== 'done') && m.engine_hours.value == null;

  return (
    <div className="maint">
      <div className="maint-top">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="חיפוש בתחזוקה…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="meter-cards">
          <button className="meter-card" onClick={() => setMeter('engine_hours')}>
            <span className="muted small">שעות מנוע</span>
            <b>{m.engine_hours.value != null ? fmtNum(m.engine_hours.value) : '—'}</b>
            <span className="muted small">{m.engine_hours.updated_at ? `עודכן ${formatDate(m.engine_hours.updated_at)}` : 'לחץ לעדכון'}</span>
          </button>
          <button className="meter-card" onClick={() => setMeter('nm')}>
            <span className="muted small">מיילים ימיים</span>
            <b>{m.nm.value != null ? fmtNum(m.nm.value) : '—'}</b>
            <span className="muted small">{m.nm.updated_at ? `עודכן ${formatDate(m.nm.updated_at)}` : 'לחץ לעדכון'}</span>
          </button>
        </div>
      </div>
      {needsHours && (
        <div className="notice" onClick={() => setMeter('engine_hours')}>
          <Icon name="alert" /> יש משימות שחוזרות לפי שעות מנוע. כדאי להזין את קריאת שעות המנוע הנוכחית.
        </div>
      )}
      {GROUPS.filter((g) => groups[g.key]?.length).map((g) => (
        <section key={g.key} className={`maint-group g-${g.key}`}>
          <div className="group-head">
            <h3>{g.title} <span className="count">{groups[g.key].length}</span></h3>
            {(g.key === 'presail' || g.key === 'haulout') && (
              <button className="btn small" onClick={() => completeAll(groups[g.key])}>
                <Icon name="check" size={14} /> סמן הכל כבוצע
              </button>
            )}
          </div>
          {g.hint && <p className="muted small hint">{g.hint}</p>}
          <div className="maint-list">
            {groups[g.key].map((t) => {
              const d = dueInfo(t, state.meters);
              const last = t.series_id ? lastDone.get(t.series_id) : undefined;
              return (
                <div key={t.id} className={`maint-row prio-edge-${t.priority}`} onClick={() => openTask(t.id)}>
                  <div className="maint-main">
                    <h4>{t.title}</h4>
                    <div className="card-meta">
                      <span className="tag">{t.area}</span>
                      <span className="tag rec"><Icon name="repeat" size={12} />{recurrenceLabel(t)}</span>
                      {last && (
                        <span className="muted small">
                          בוצע לאחרונה {formatDate(last.completed_at)}
                          {last.done_hours != null && ` · ${fmtNum(last.done_hours)} ${HOURS}`}
                          {last.done_nm != null && ` · ${fmtNum(last.done_nm)} ${NM}`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="maint-due">
                    {d.state !== 'event' && d.label && <span className={`due due-${d.state}`}>{d.label}</span>}
                    {t.due_date && <span className="muted small">{formatDate(t.due_date)}</span>}
                    {d.progress != null && (
                      <div className={`bar due-${d.state}`}><i style={{ width: `${Math.max(3, Math.min(100, d.progress * 100))}%` }} /></div>
                    )}
                  </div>
                  <button className="quick done" title="בוצע" aria-label="סמן כבוצע"
                    onClick={(e) => { e.stopPropagation(); complete(t); }}>
                    <Icon name="check" size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {!Object.keys(groups).length && (
        <p className="empty">אין משימות תחזוקה חוזרות{q && ' שמתאימות לחיפוש'}. לחצו על + כדי להוסיף.</p>
      )}
      {meter && <MeterDialog meterKey={meter} onClose={() => setMeter(null)} />}
    </div>
  );
}
