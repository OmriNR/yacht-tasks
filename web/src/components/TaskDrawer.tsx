import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import {
  Currency, CURRENCY_SYMBOL, EVENT_LABEL, HOURS, isFault, NM, PRIORITIES, RecEvent, RecUnit, STATUSES, Status, Task, TYPES,
  UNIT_LABEL,
} from '../types';
import { fmtMoney, fmtNum, formatDate, isRecurring, todayIso } from '../logic';
import { api } from '../api';
import { Icon } from './Icon';
import { DueBadge } from './TaskCard';
import { DateInput, EditDate, EditNum, EditText } from './Fields';
import { legLabel } from '../sails';

type Draft = Partial<Task>;
const NEW_DEFAULTS: Draft = { title: '', status: 'new', priority: 3, type: 'שפצור', area: 'כללי', description: '', currency: 'ILS' };

/** When a new recurring task was last done; the first due point is counted from it. */
interface LastDone { date: string; hours: number | null; nm: number | null }

/** Same rule as the server: adding months keeps the day, clamped to the end of a shorter month. */
function addInterval(iso: string, n: number, unit: RecUnit) {
  const d = new Date(`${iso}T12:00:00`);
  if (unit === 'days') d.setDate(d.getDate() + n);
  else if (unit === 'weeks') d.setDate(d.getDate() + 7 * n);
  else {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + (unit === 'years' ? 12 * n : n));
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A fault that was already fixed can be recorded as completed right away. */
const canOpenDone = (d: Draft) => isFault(d as Task) && !isRecurring(d as Task);

export default function TaskDrawer({ id, preset }: { id: number | 'new'; preset?: Draft }) {
  const { state, voyages, run, closeTask, openTask, openSail, areas, toast } = useStore();
  const isNew = id === 'new';
  const serverTask = isNew ? undefined : state.tasks.find((t) => t.id === id);
  const [draft, setDraft] = useState<Draft>(() => ({ ...NEW_DEFAULTS, ...preset }));
  const [draftSubs, setDraftSubs] = useState<string[]>([]);
  const [prioTouched, setPrioTouched] = useState(!!preset?.priority);
  const [newSub, setNewSub] = useState('');
  const [last, setLast] = useState<LastDone>({ date: '', hours: null, nm: null });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeTask();
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [closeTask]);

  const t: Draft = isNew ? draft : serverTask || {};
  const subs = useMemo(() => (isNew ? [] : state.tasks.filter((x) => x.parent_id === id)), [state.tasks, id, isNew]);
  const parent = t.parent_id ? state.tasks.find((x) => x.id === t.parent_id) : undefined;
  const sail = t.sail_id ? state.sails.find((x) => x.id === t.sail_id) : undefined;
  const history = useMemo(() => (t.series_id
    ? state.tasks.filter((x) => x.series_id === t.series_id && x.status === 'done' && x.id !== t.id)
      .sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
    : []), [state.tasks, t.series_id, t.id]);

  if (!isNew && !serverTask) {
    return (
      <div className="overlay" onMouseDown={closeTask}>
        <aside className="drawer"><p className="empty">המשימה לא נמצאה (אולי נמחקה).</p></aside>
      </div>
    );
  }

  const patch = (fields: Draft) => {
    if (isNew) {
      setDraft((d) => {
        const next = { ...d, ...fields };
        if ('type' in fields && !prioTouched) next.priority = TYPES.find((x) => x.name === fields.type)?.priority ?? 3;
        // Only a one-time fault can be opened as already completed
        if (next.status === 'done' && !canOpenDone(next)) next.status = 'new';
        return next;
      });
      return;
    }
    run(() => api.updateTask(id as number, fields), fields.status === 'done' ? 'כל הכבוד! המשימה הושלמה' : undefined);
  };

  const fault = isFault(t as Task);
  const openSubs = subs.some((s) => s.status !== 'done');
  const recurring = isRecurring(t as Task);
  const recMode = t.rec_event ? 'event' : recurring ? 'usage' : 'none';

  const create = async () => {
    if (!draft.title?.trim()) { toast('צריך לתת שם למשימה', 'error'); return; }
    setSaving(true);
    const body = { ...draft };
    if (body.rec_every || body.rec_hours || body.rec_nm) {
      if (last.date && last.date > todayIso()) { toast('תאריך הביצוע האחרון לא יכול להיות בעתיד', 'error'); setSaving(false); return; }
      // The first due point counts from when it was last done; if that's unknown, from now
      if (body.rec_every && body.rec_unit) body.due_date = addInterval(last.date || todayIso(), body.rec_every, body.rec_unit);
      const hours = last.hours ?? state.meters.engine_hours.value;
      if (body.rec_hours && hours != null) body.due_hours = hours + body.rec_hours;
      const nm = last.nm ?? state.meters.nm.value;
      if (body.rec_nm && nm != null) body.due_nm = nm + body.rec_nm;
    }
    const created = await run(async () => {
      const task = await api.createTask(body);
      for (const s of draftSubs) await api.createTask({ title: s, parent_id: task.id });
      return task;
    }, 'המשימה נוצרה');
    setSaving(false);
    if (created) closeTask();
  };

  const addSub = () => {
    const title = newSub.trim();
    if (!title) return;
    setNewSub('');
    if (isNew) {
      setDraftSubs([...draftSubs, title]);
      // An open sub-task means the fault isn't fixed yet
      if (draft.status === 'done') patch({ status: 'in_progress' });
    } else run(() => api.createTask({ title, parent_id: id as number }));
  };

  const cycleSub = (s: Task) => {
    const next: Status = s.status === 'new' ? 'in_progress' : s.status === 'in_progress' ? 'done' : 'new';
    const closesParent = next === 'done' && subs.every((x) => x.id === s.id || x.status === 'done');
    run(() => api.updateTask(s.id, { status: next }), closesParent ? 'כל תתי-המשימות הושלמו — המשימה נסגרה' : undefined);
  };

  const del = async () => {
    const extra = subs.length ? ` ואת ${subs.length} תתי-המשימות שלה` : '';
    if (!confirm(`למחוק את המשימה "${t.title}"${extra}?`)) return;
    await run(() => api.deleteTask(id as number), 'המשימה נמחקה');
    closeTask();
  };

  const setRecMode = (mode: string) => {
    const clear = { rec_every: null, rec_unit: null, rec_hours: null, rec_nm: null, rec_event: null } as Draft;
    if (mode === 'none') patch(clear);
    else if (mode === 'usage') patch({ ...clear, rec_every: 6, rec_unit: 'months' });
    else patch({ ...clear, rec_event: mode as RecEvent, due_date: null, due_hours: null, due_nm: null });
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeTask()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={isNew ? 'משימה חדשה' : t.title}>
        <div className="drawer-head">
          <button className="icon-btn" onClick={closeTask} aria-label="סגירה"><Icon name="back" /></button>
          <span className="muted small">{isNew ? 'משימה חדשה' : `משימה #${t.id}`}</span>
          {!isNew && <button className="icon-btn danger ms-auto" onClick={del} aria-label="מחיקה" title="מחיקה"><Icon name="trash" /></button>}
        </div>

        <div className="drawer-body">
          {parent && (
            <button className="btn link parent-link" onClick={() => openTask(parent.id)}>
              ↩ תת-משימה של: {parent.title}
            </button>
          )}
          {sail && (
            <button className="btn link parent-link" onClick={() => openSail(sail.id)}>
              <Icon name="sail" size={14} /> נמצאה בהפלגה: {legLabel(sail, voyages)}
            </button>
          )}
          <EditText className="title-input" multiline rows={1} value={t.title || ''} placeholder={fault ? 'תיאור התקלה' : 'מה צריך לעשות?'}
            autoFocus={isNew} onCommit={(v) => v.trim() ? patch({ title: v.trim() }) : toast('הכותרת לא יכולה להיות ריקה', 'error')}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur(); } }} />

          <div className="segmented" role="radiogroup" aria-label="סטטוס">
            {STATUSES.map((s) => {
              const blocked = s.key === 'done' && (openSubs || draftSubs.length > 0);
              return (
                <button key={s.key} role="radio" aria-checked={t.status === s.key}
                  className={`st-${s.key} ${t.status === s.key ? 'active' : ''}`}
                  disabled={blocked || (isNew && s.key === 'done' && !canOpenDone(draft))}
                  title={blocked ? 'יש תתי-משימות פתוחות' : undefined}
                  onClick={() => patch({ status: s.key })}>
                  {s.key === 'done' && <Icon name="check" size={14} />}{s.label}
                </button>
              );
            })}
          </div>
          {openSubs && <p className="muted small hint">המשימה תיסגר אוטומטית כשכל תתי-המשימות יושלמו.</p>}
          {!isNew && t.status !== 'done' && <div className="due-line"><DueBadge task={t as Task} /></div>}
          {t.status === 'done' && t.completed_at && (
            <p className="muted small">הושלם ב-{formatDate(t.completed_at)}
              {t.done_hours != null && ` · ${fmtNum(t.done_hours)} ${HOURS}`}{t.done_nm != null && ` · ${fmtNum(t.done_nm)} ${NM}`}</p>
          )}

          <div className="form-grid">
            <label className="field">
              <span>עדיפות</span>
              <select value={t.priority ?? 3} className={`prio-select p${t.priority}`}
                onChange={(e) => { setPrioTouched(true); patch({ priority: Number(e.target.value) }); }}>
                {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>סוג</span>
              <select value={t.type} onChange={(e) => patch({ type: e.target.value })}>
                {TYPES.map((x) => <option key={x.name}>{x.name}</option>)}
                {t.type && !TYPES.some((x) => x.name === t.type) && <option>{t.type}</option>}
              </select>
            </label>
            {!parent && (
              <label className="field">
                <span>מדור</span>
                <EditText list="areas-dl" value={t.area || ''} onCommit={(v) => patch({ area: v.trim() || 'כללי' })} />
                <datalist id="areas-dl">{areas.map((a) => <option key={a} value={a} />)}</datalist>
              </label>
            )}
            <label className="field">
              <span>עלות</span>
              <div className="cost-input">
                <EditNum value={t.cost} onCommit={(v) => patch({ cost: v })} placeholder="—" />
                <select value={t.currency || 'ILS'} aria-label="מטבע" onChange={(e) => patch({ currency: e.target.value as Currency })}>
                  {(Object.keys(CURRENCY_SYMBOL) as Currency[]).map((c) => <option key={c} value={c}>{CURRENCY_SYMBOL[c]}</option>)}
                </select>
              </div>
              {t.currency === 'EUR' && t.cost != null && (t.cost_ils != null
                ? <span className="muted small fx-note" title={t.fx_source === 'manual' ? 'בנק ישראל לא היה זמין; נעשה שימוש בשער שהוגדר באפליקציה' : 'השער היציג של בנק ישראל'}>
                    = {fmtMoney(t.cost_ils)} · שער {t.fx_rate} ({formatDate(t.fx_date ?? null)}{t.fx_source === 'manual' ? ', ידני' : ''})
                  </span>
                : isNew && <span className="muted small fx-note">יומר לשקלים לפי השער היציג של היום</span>)}
            </label>
            {recMode === 'none' && !parent && (
              <label className="field">
                <span>תאריך יעד</span>
                <EditDate value={t.due_date} onCommit={(v) => patch({ due_date: v })} />
              </label>
            )}
          </div>

          {fault && !parent && (
            <section className="drawer-section fault-section">
              <h4><Icon name="alert" size={16} /> פרטי התקלה</h4>
              <div className="form-grid">
                <label className="field"><span>תאריך התקלה</span>
                  <EditDate value={t.fault_date ?? (isNew ? null : t.created_at?.slice(0, 10))} max={todayIso()}
                    onCommit={(v) => patch({ fault_date: v })} aria-label="תאריך התקלה" />
                </label>
                <label className="field"><span>נמצאה בהפלגה</span>
                  <select value={t.sail_id ?? ''} onChange={(e) => patch({ sail_id: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">— לא בהפלגה —</option>
                    {state.sails.map((x) => (
                      <option key={x.id} value={x.id}>{legLabel(x, voyages)}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span>פתרון התקלה</span>
                <EditText multiline rows={3} value={t.solution || ''} placeholder="מה נעשה כדי לתקן? חלקים, מי תיקן…"
                  onCommit={(v) => patch({ solution: v })} />
              </label>
            </section>
          )}

          <label className="field">
            <span>{fault ? 'פרטים נוספים' : 'תיאור / הערות'}</span>
            <EditText multiline rows={3} value={t.description || ''} placeholder="פרטים, מק״טים, קישורים…"
              onCommit={(v) => patch({ description: v })} />
          </label>

          {!parent && (
            <section className="drawer-section">
              <h4><Icon name="sub" size={16} /> תתי-משימות
                {subs.length > 0 && <span className="count">{subs.filter((s) => s.status === 'done').length}/{subs.length}</span>}
              </h4>
              {subs.length > 0 && (
                <div className="bar sub-bar"><i style={{ width: `${(subs.filter((s) => s.status === 'done').length / subs.length) * 100}%` }} /></div>
              )}
              <ul className="subtasks">
                {subs.map((s) => (
                  <li key={s.id} className={`sub st-${s.status}`}>
                    <button className={`sub-check st-${s.status}`} onClick={() => cycleSub(s)}
                      aria-label={`סטטוס: ${s.status}`} title="לחיצה מעבירה סטטוס: חדש → בתהליך → הושלם">
                      {s.status === 'done' && <Icon name="check" size={13} />}
                    </button>
                    <EditText className="sub-title" value={s.title}
                      onCommit={(v) => v.trim() && run(() => api.updateTask(s.id, { title: v.trim() }))}
                      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).blur()} />
                    <button className="icon-btn subtle" aria-label="מחיקה"
                      onClick={() => confirm(`למחוק את "${s.title}"?`) && run(() => api.deleteTask(s.id))}>
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                ))}
                {draftSubs.map((s, i) => (
                  <li key={i} className="sub st-new">
                    <span className="sub-check st-new" />
                    <span className="sub-title">{s}</span>
                    <button className="icon-btn subtle" onClick={() => setDraftSubs(draftSubs.filter((_, j) => j !== i))}
                      aria-label="הסרה"><Icon name="close" size={14} /></button>
                  </li>
                ))}
              </ul>
              <div className="add-sub">
                <input placeholder="+ הוספת תת-משימה" value={newSub} onChange={(e) => setNewSub(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addSub()} />
                {newSub && <button className="btn small" onClick={addSub}>הוספה</button>}
              </div>
            </section>
          )}

          {!parent && (
            <section className="drawer-section">
              <h4><Icon name="repeat" size={16} /> משימה חוזרת</h4>
              <select value={recMode === 'event' ? t.rec_event! : recMode} onChange={(e) => setRecMode(e.target.value)}>
                <option value="none">לא חוזרת</option>
                <option value="usage">לפי זמן ו/או שימוש</option>
                {(Object.keys(EVENT_LABEL) as RecEvent[]).map((k) => <option key={k} value={k}>{EVENT_LABEL[k]}</option>)}
              </select>
              {recMode === 'usage' && (
                <>
                  <p className="muted small hint">המשימה תחזור לפי מה שיגיע קודם. אפשר למלא שדה אחד או יותר.</p>
                  <div className="rec-grid">
                    <span>כל</span>
                    <EditNum value={t.rec_every} min={1} placeholder="—" onCommit={(v) => patch({ rec_every: v, rec_unit: v ? (t.rec_unit || 'months') : null })} />
                    <select value={t.rec_unit || 'months'} onChange={(e) => patch({ rec_unit: e.target.value as RecUnit, rec_every: t.rec_every || 1 })}>
                      {(Object.keys(UNIT_LABEL) as RecUnit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                    </select>
                    <span>כל</span>
                    <EditNum value={t.rec_hours} placeholder="—" onCommit={(v) => patch({ rec_hours: v })} />
                    <span>שעות מנוע</span>
                    <span>כל</span>
                    <EditNum value={t.rec_nm} placeholder="—" onCommit={(v) => patch({ rec_nm: v })} />
                    <span>מיילים ימיים</span>
                  </div>
                  {isNew ? (
                    <>
                      <h5>בוצע לאחרונה <span className="muted small">(ריק = נספר מהיום / מהקריאה הנוכחית)</span></h5>
                      <div className="form-grid">
                        {!!t.rec_every && (
                          <label className="field"><span>תאריך</span>
                            <DateInput max={todayIso()} value={last.date} onChange={(v) => setLast((l) => ({ ...l, date: v }))} aria-label="בוצע לאחרונה" />
                          </label>
                        )}
                        {!!t.rec_hours && (
                          <label className="field"><span>בשעות מנוע</span>
                            <EditNum value={last.hours} placeholder={state.meters.engine_hours.value != null ? fmtNum(state.meters.engine_hours.value) : '—'}
                              onCommit={(v) => setLast((l) => ({ ...l, hours: v }))} />
                          </label>
                        )}
                        {!!t.rec_nm && (
                          <label className="field"><span>במיילים</span>
                            <EditNum value={last.nm} placeholder={state.meters.nm.value != null ? fmtNum(state.meters.nm.value) : '—'}
                              onCommit={(v) => setLast((l) => ({ ...l, nm: v }))} />
                          </label>
                        )}
                      </div>
                    </>
                  ) : (<>
                  <h5>המועד הבא</h5>
                  <div className="form-grid">
                    {t.rec_every && (
                      <label className="field"><span>תאריך</span>
                        <EditDate value={t.due_date} onCommit={(v) => patch({ due_date: v })} />
                      </label>
                    )}
                    {!!t.rec_hours && (
                      <label className="field"><span>בשעות מנוע</span>
                        <EditNum value={t.due_hours} placeholder={state.meters.engine_hours.value != null ? fmtNum(state.meters.engine_hours.value + t.rec_hours) : '—'}
                          onCommit={(v) => patch({ due_hours: v })} />
                      </label>
                    )}
                    {!!t.rec_nm && (
                      <label className="field"><span>במיילים</span>
                        <EditNum value={t.due_nm} placeholder={state.meters.nm.value != null ? fmtNum(state.meters.nm.value + t.rec_nm) : '—'}
                          onCommit={(v) => patch({ due_nm: v })} />
                      </label>
                    )}
                  </div>
                  </>)}
                </>
              )}
              {recMode !== 'none' && <p className="muted small hint">כשמסמנים כהושלם, נוצרת אוטומטית המשימה הבאה (כולל תתי-המשימות).</p>}
            </section>
          )}

          {history.length > 0 && (
            <section className="drawer-section">
              <h4>היסטוריית ביצוע</h4>
              <ul className="history">
                {history.map((h) => (
                  <li key={h.id}>
                    <span>{formatDate(h.completed_at)}</span>
                    {h.done_hours != null && <span className="muted">{fmtNum(h.done_hours)} {HOURS}</span>}
                    {h.done_nm != null && <span className="muted">{fmtNum(h.done_nm)} {NM}</span>}
                    {h.cost != null && <span className="muted">{fmtMoney(h.cost, h.currency)}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!isNew && (
            <p className="muted small meta-line">נוצרה {formatDate(t.created_at || null)} · עודכנה {formatDate(t.updated_at || null)}</p>
          )}
        </div>

        {isNew && (
          <div className="drawer-foot">
            <button className="btn primary grow" onClick={create} disabled={saving}>יצירת משימה</button>
            <button className="btn" onClick={closeTask}>ביטול</button>
          </div>
        )}
      </aside>
    </div>
  );
}
