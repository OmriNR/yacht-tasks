import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { FAULT_TYPES, STATUS_LABEL, Task } from '../types';
import { costIn, fmtMoney, formatDate, searchMatch } from '../logic';
import { fmtSailDate, sailTitle } from '../sails';
import { usePersisted } from './Board';
import { Icon } from './Icon';

/** The day a fault happened: as recorded, or else the day it was opened. */
export const faultDate = (t: Task) => t.fault_date || t.created_at.slice(0, 10);

/** Badge colour for each fault type, from the priority scale (1 = red) */
const TYPE_COLOR: Record<string, number> = { 'תקלה חמורה': 1, 'בטיחות': 2, 'תקלה': 3, 'תקלה קלה': 4 };

/**
 * The fault log: every task of a fault type, newest first, with when it happened, how it was fixed and what it cost.
 * Faults found on a sail (from the sail's "faults" section) appear here too, linked back to the sail.
 */
export default function Faults() {
  const { state, areas, openTask, openSail } = useStore();
  const [q, setQ] = useState('');
  const [p, setP] = usePersisted<{ status: string; type: string; area: string }>('faults-prefs', { status: '', type: '', area: '' });

  const all = useMemo(() => state.tasks.filter((t) => !t.parent_id && FAULT_TYPES.includes(t.type)), [state.tasks]);
  const rows = useMemo(() => all
    .filter((t) => !p.type || t.type === p.type)
    .filter((t) => !p.area || t.area === p.area)
    .filter((t) => (p.status === 'open' ? t.status !== 'done' : p.status === 'done' ? t.status === 'done' : true))
    .filter((t) => searchMatch({ title: t.title, description: `${t.description} ${t.solution}`, area: t.area }, q))
    .sort((a, b) => faultDate(b).localeCompare(faultDate(a)) || b.id - a.id), [all, p, q]);

  const open = all.filter((t) => t.status !== 'done').length;
  const total = rows.reduce((s, t) => s + costIn(t, 'ILS', state.settings), 0);

  return (
    <div className="faults">
      <div className="filters">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="חיפוש בתיאור או בפתרון…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select value={p.status} onChange={(e) => setP({ ...p, status: e.target.value })} className={p.status ? 'on' : ''} aria-label="סטטוס">
          <option value="">כל התקלות</option>
          <option value="open">פתוחות</option>
          <option value="done">תוקנו</option>
        </select>
        <select value={p.type} onChange={(e) => setP({ ...p, type: e.target.value })} className={p.type ? 'on' : ''} aria-label="סוג התקלה">
          <option value="">כל הסוגים</option>
          {FAULT_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select value={p.area} onChange={(e) => setP({ ...p, area: e.target.value })} className={p.area ? 'on' : ''} aria-label="מדור">
          <option value="">כל המדורים</option>
          {areas.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>

      <div className="list-summary muted small">
        {rows.length} תקלות{open > 0 && <> · <span className="warn">{open} פתוחות</span></>}
        {total > 0 && <> · סה״כ עלות {fmtMoney(Math.round(total))}</>}
      </div>

      <div className="list">
        <div className="fault-row list-head">
          <span>תאריך</span><span>תיאור התקלה</span><span>פתרון</span><span>מדור</span><span>סוג</span><span>מחיר</span><span>סטטוס</span>
        </div>
        {rows.map((t) => {
          const sail = t.sail_id ? state.sails.find((s) => s.id === t.sail_id) : undefined;
          return (
            <div key={t.id} className={`fault-row prio-edge-${t.priority}`} role="button" tabIndex={0}
              onClick={() => openTask(t.id)} onKeyDown={(e) => e.key === 'Enter' && openTask(t.id)}>
              <span className="cell-date">{formatDate(faultDate(t))}</span>
              <span className="title">
                <b>{t.title}</b>
                {t.description && <span className="muted small clamp">{t.description}</span>}
                {sail && (
                  <button className="btn link small sail-ref" onClick={(e) => { e.stopPropagation(); openSail(sail.id); }}>
                    <Icon name="sail" size={13} /> {sailTitle(sail)}{sail.depart_at && ` · ${fmtSailDate(sail.depart_at)}`}
                  </button>
                )}
              </span>
              <span className={`cell-solution ${t.solution ? '' : 'muted'}`}>{t.solution || '—'}</span>
              <span className="cell-area">{t.area}</span>
              <span><span className={`prio prio-${TYPE_COLOR[t.type] || 3}`}>{t.type}</span></span>
              <span className="cell-cost">{t.cost != null ? fmtMoney(t.cost, t.currency) : ''}</span>
              <span><span className={`status-pill st-${t.status}`}>{t.status === 'done' ? 'תוקנה' : STATUS_LABEL[t.status]}</span></span>
            </div>
          );
        })}
        {!rows.length && <p className="empty">{all.length ? 'לא נמצאו תקלות' : 'עוד לא נרשמו תקלות'}</p>}
      </div>
      <p className="muted small hint">תקלה היא משימה מסוג תקלה / תקלה חמורה / בטיחות / תקלה קלה: היא מופיעה גם בלוח עד שהיא מתוקנת,
        ועלותה נכללת בדוחות. תקלות שנפתחות מתוך הפלגה מקושרות אליה.</p>
    </div>
  );
}
