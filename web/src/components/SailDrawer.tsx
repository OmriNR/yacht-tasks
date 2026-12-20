import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { HOURS, KN, NM, Sail, STATUS_LABEL, Task, WEATHER, WIND_DIRS, WindDir } from '../types';
import { capturePosition, fmtPosition, LOG_EVERY_MIN, mapUrl, setAutoLogSail, useAutoLogSail } from '../autolog';
import { fmtNum, formatDate } from '../logic';
import { api } from '../api';
import { crewCsv, engineUsed, fmtDuration, fmtSailDate, nowLocal, sailMinutes, sailTitle } from '../sails';
import { EditDate, EditNum, EditText } from './Fields';
import { CrewSection } from './Crew';
import Gallery from './Gallery';
import { Icon } from './Icon';
import { PriorityBadge } from './TaskCard';

type Draft = Partial<Sail>;

export default function SailDrawer({ id, onSaved }: { id: number | 'new'; onSaved: (id: number) => void }) {
  const { state, run, closeSail, openTask, toast } = useStore();
  const isNew = id === 'new';
  const server = isNew ? undefined : state.sails.find((s) => s.id === id);
  const [draft, setDraft] = useState<Draft>(() => newDraft(state.sails, state.meters.engine_hours.value));
  const [saving, setSaving] = useState(false);
  const [fault, setFault] = useState('');
  const savingRef = useRef<Promise<number | undefined> | null>(null);

  useEffect(() => {
    // A task opened from this sail sits on top and handles Escape itself
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !/\/(t\d+|new)$/.test(location.hash) && closeSail();
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [closeSail]);

  const s: Draft = isNew ? draft : server || {};
  const places = useMemo(() => [...new Set(state.sails.flatMap((x) => [x.from_place, x.to_place]).filter(Boolean))].sort(),
    [state.sails]);
  const photos = useMemo(() => (isNew ? [] : state.photos.filter((p) => p.sail_id === id)), [state.photos, id, isNew]);
  const faults = useMemo(() => (isNew ? [] : state.tasks.filter((t) => t.sail_id === id)), [state.tasks, id, isNew]);
  const log = useMemo(() => (isNew ? [] : state.log.filter((e) => e.sail_id === id)), [state.log, id, isNew]);
  const autoSail = useAutoLogSail();
  const autoOn = !isNew && autoSail === id;
  const [locating, setLocating] = useState(false);

  if (!isNew && !server) {
    return (
      <div className="overlay" onMouseDown={closeSail}>
        <aside className="drawer"><p className="empty">ההפלגה לא נמצאה (אולי נמחקה).</p></aside>
      </div>
    );
  }

  const patch = (fields: Draft) => {
    if (isNew) setDraft((d) => ({ ...d, ...fields }));
    else run(() => api.updateSail(id as number, fields));
  };

  /** Save a new sail (once, even if called twice) and return its id. */
  const ensureSaved = async () => {
    if (!isNew) return id as number;
    if (!savingRef.current) {
      savingRef.current = (async () => {
        setSaving(true);
        const created = await run(() => api.createSail(draft), 'ההפלגה נשמרה');
        setSaving(false);
        if (created) onSaved(created.id);
        else savingRef.current = null;
        return created?.id;
      })();
    }
    return savingRef.current;
  };

  const del = async () => {
    if (!confirm(`למחוק את ההפלגה "${sailTitle(s as Sail)}"${photos.length ? ` ואת ${photos.length} התמונות שלה` : ''}?`)) return;
    await run(() => api.deleteSail(id as number), 'ההפלגה נמחקה');
    closeSail();
  };

  const addFault = async (details: boolean) => {
    const title = fault.trim();
    if (!title && !details) return;
    const sailId = await ensureSaved();
    if (!sailId) return;
    const preset: Partial<Task> = {
      title, type: 'תקלה', priority: 2, sail_id: sailId, fault_date: (s.depart_at || nowLocal()).slice(0, 10),
      description: `נמצא בהפלגה ${fmtSailDate(s.depart_at || null)}: ${sailTitle(s as Sail)}`,
    };
    setFault('');
    if (details) openTask('new', preset);
    else await run(() => api.createTask(preset), 'התקלה נפתחה');
  };

  const logNow = async () => {
    const sailId = await ensureSaved();
    if (!sailId) return;
    setLocating(true);
    const entry = await capturePosition();
    await run(() => api.addLog(sailId, entry), entry.lat != null ? 'המיקום נרשם' : undefined);
    if (entry.lat == null) toast(`${entry.note} — נרשמה השעה בלבד`, 'error');
    setLocating(false);
  };

  const toggleAuto = async () => {
    if (autoOn) { setAutoLogSail(null); toast('הרישום האוטומטי נעצר'); return; }
    const sailId = await ensureSaved();
    if (!sailId) return;
    if (autoSail && autoSail !== sailId && !confirm('מכשיר זה כבר רושם מיקום להפלגה אחרת. לעבור להפלגה הזו?')) return;
    setAutoLogSail(sailId);
    toast(`ירשם מיקום כל ${LOG_EVERY_MIN} דקות`);
  };

  const mins = sailMinutes(s as Sail);
  const used = engineUsed(s as Sail);
  const calcSpeed = mins && s.distance_nm ? s.distance_nm / (mins / 60) : null;
  const meterHours = state.meters.engine_hours.value;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeSail()}>
      <aside className="drawer sail-drawer" role="dialog" aria-modal="true" aria-label={isNew ? 'הפלגה חדשה' : sailTitle(s as Sail)}>
        <div className="drawer-head">
          <button className="icon-btn" onClick={closeSail} aria-label="סגירה"><Icon name="back" /></button>
          <span className="muted small">{isNew ? 'הפלגה חדשה' : fmtSailDate(s.depart_at || null) || `הפלגה #${id}`}</span>
          {!isNew && <button className="icon-btn danger ms-auto" onClick={del} aria-label="מחיקה" title="מחיקה"><Icon name="trash" /></button>}
        </div>

        <div className="drawer-body">
          {/* Route */}
          <div className="route">
            <label className="field">
              <span><Icon name="pin" size={13} /> יציאה מ-</span>
              <EditText list="places-dl" value={s.from_place || ''} placeholder="מרינה הרצליה" autoFocus={isNew}
                onCommit={(v) => patch({ from_place: v.trim() })} />
            </label>
            <span className="route-arrow" aria-hidden="true">←</span>
            <label className="field">
              <span><Icon name="pin" size={13} /> יעד</span>
              <EditText list="places-dl" value={s.to_place || ''} placeholder="יפו"
                onCommit={(v) => patch({ to_place: v.trim() })} />
            </label>
            <datalist id="places-dl">{places.map((p) => <option key={p} value={p} />)}</datalist>
          </div>
          {s.from_place && s.to_place !== s.from_place && (
            <button className="btn link small" onClick={() => patch({ to_place: s.from_place })}>↩ הלוך-חזור לאותו נמל</button>
          )}

          <section className="drawer-section sail-times">
            <h4><Icon name="clock" size={16} /> זמנים</h4>
            <div className="form-grid dates">
              <label className="field"><span>יציאה</span>
                <EditDate time value={s.depart_at} onCommit={(v) => patch({ depart_at: v })} aria-label="יציאה" />
              </label>
              <label className="field"><span>הגעה</span>
                <EditDate time value={s.arrive_at} min={s.depart_at || undefined} onCommit={(v) => patch({ arrive_at: v })} aria-label="הגעה" />
              </label>
            </div>
          </section>

          {/* Summary strip */}
          {(mins != null || s.distance_nm != null || used != null) && (
            <div className="sail-summary">
              {mins != null && <div><Icon name="clock" size={16} /><b>{fmtDuration(mins)}</b><span>משך</span></div>}
              {s.distance_nm != null && <div><Icon name="wave" size={16} /><b>{fmtNum(s.distance_nm)}</b><span>{NM}</span></div>}
              {(s.avg_speed ?? calcSpeed) != null && <div><Icon name="sail" size={16} /><b>{fmtNum(s.avg_speed ?? calcSpeed!)}</b><span>{KN} ממוצע</span></div>}
              {used != null && <div><Icon name="gauge" size={16} /><b>{fmtNum(used)}</b><span>{HOURS}</span></div>}
            </div>
          )}


          <section className="drawer-section">
            <h4><Icon name="gauge" size={16} /> מנוע, מרחק ומהירות</h4>
            <div className="form-grid">
              <label className="field"><span>שעות מנוע ביציאה</span>
                <EditNum value={s.engine_start} placeholder={meterHours != null ? fmtNum(meterHours) : '—'} onCommit={(v) => patch({ engine_start: v })} />
              </label>
              <label className="field"><span>שעות מנוע בחזרה</span>
                <EditNum value={s.engine_end} placeholder="—" onCommit={(v) => patch({ engine_end: v })} />
              </label>
              <label className="field"><span>מרחק ({NM})</span>
                <EditNum value={s.distance_nm} placeholder="—" onCommit={(v) => patch({ distance_nm: v })} />
              </label>
              <label className="field"><span>מהירות ממוצעת ({KN})</span>
                <EditNum value={s.avg_speed} placeholder={calcSpeed ? fmtNum(calcSpeed) : '—'} onCommit={(v) => patch({ avg_speed: v })} />
              </label>
              <label className="field"><span>מהירות מרבית ({KN})</span>
                <EditNum value={s.max_speed} placeholder="—" onCommit={(v) => patch({ max_speed: v })} />
              </label>
              <label className="field"><span>תדלוק (ליטר)</span>
                <EditNum value={s.fuel_added} placeholder="—" onCommit={(v) => patch({ fuel_added: v })} />
              </label>
            </div>
            <p className="muted small hint">שעות המנוע בחזרה והמרחק מעדכנים את מוני הסירה.</p>
          </section>

          <section className="drawer-section">
            <h4><Icon name="wind" size={16} /> מזג אוויר וים</h4>
            <div className="conditions">
              <div className="compass" role="radiogroup" aria-label="כיוון הרוח (מאיפה נושבת)">
                {WIND_DIRS.map((w) => (
                  <button key={w.key} role="radio" aria-checked={s.wind_dir === w.key} title={w.label}
                    className={`cdir d-${w.key} ${s.wind_dir === w.key ? 'on' : ''}`}
                    onClick={() => patch({ wind_dir: s.wind_dir === w.key ? null : (w.key as WindDir) })}>
                    {w.key}
                  </button>
                ))}
                <span className="compass-label">{WIND_DIRS.find((w) => w.key === s.wind_dir)?.label || 'כיוון רוח'}</span>
              </div>
              <div className="form-grid cond-fields">
                <label className="field"><span>רוח ({KN})</span>
                  <EditNum value={s.wind_speed} placeholder="—" onCommit={(v) => patch({ wind_speed: v })} />
                </label>
                <label className="field"><span>משבים ({KN})</span>
                  <EditNum value={s.wind_gust} placeholder="—" onCommit={(v) => patch({ wind_gust: v })} />
                </label>
                <label className="field"><span>גובה גלים (מ׳)</span>
                  <EditNum value={s.wave_height} step="0.1" placeholder="—" onCommit={(v) => patch({ wave_height: v })} />
                </label>
              </div>
            </div>
            <div className="chips" role="radiogroup" aria-label="מזג אוויר">
              {WEATHER.map((w) => (
                <button key={w.key} role="radio" aria-checked={s.weather === w.key} className={`chip ${s.weather === w.key ? 'on' : ''}`}
                  onClick={() => patch({ weather: s.weather === w.key ? null : w.key })}>
                  <span aria-hidden="true">{w.emoji}</span>{w.label}
                </button>
              ))}
            </div>
          </section>

          <section className="drawer-section">
            <h4><Icon name="users" size={16} /> משתתפים {s.crew?.length ? <span className="count">{s.crew.length}</span> : null}</h4>
            <CrewSection value={s.crew || []} onChange={(crew) => patch({ crew })}
              date={(s.depart_at || nowLocal()).slice(0, 10)}
              onExport={isNew ? undefined : () => crewCsv(server!, state.crew)} />
          </section>

          <section className="drawer-section">
            <h4><Icon name="camera" size={16} /> תמונות {photos.length > 0 && <span className="count">{photos.length}</span>}</h4>
            <Gallery photos={photos} coverId={s.cover_photo_id ?? null} ensureSail={ensureSaved}
              onSetCover={(pid) => patch({ cover_photo_id: pid })} />
          </section>

          <section className="drawer-section">
            <h4><Icon name="alert" size={16} /> תקלות שהתגלו {faults.length > 0 && <span className="count">{faults.length}</span>}</h4>
            {faults.length > 0 && (
              <ul className="fault-list">
                {faults.map((t) => (
                  <li key={t.id}>
                    <button onClick={() => openTask(t.id)}>
                      <PriorityBadge p={t.priority} />
                      <span className="grow">
                        {t.title}
                        {t.solution && <span className="muted small fault-solution">פתרון: {t.solution}</span>}
                      </span>
                      {t.fault_date && <span className="muted small">{formatDate(t.fault_date)}</span>}
                      <span className={`status-pill st-${t.status}`}>{STATUS_LABEL[t.status]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="add-sub">
              <input placeholder="מה התקלקל? (נפתחת משימה בלוח)" value={fault} onChange={(e) => setFault(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addFault(false)} />
              {fault.trim() && <button className="btn small" onClick={() => addFault(false)}>פתיחה</button>}
              <button className="btn small" onClick={() => addFault(true)} title="פתיחת תקלה עם כל הפרטים">פרטים…</button>
            </div>
          </section>

          <section className="drawer-section">
            <h4><Icon name="locate" size={16} /> יומן מיקום (GPS) {log.length > 0 && <span className="count">{log.length}</span>}</h4>
            <div className="crew-actions">
              <button className={`btn small ${autoOn ? 'primary' : ''}`} onClick={toggleAuto} aria-pressed={autoOn}>
                {autoOn ? <><span className="live-dot" /> רישום כל חצי שעה פעיל · עצירה</> : <><Icon name="clock" size={14} /> רישום אוטומטי כל חצי שעה</>}
              </button>
              <button className="btn small" onClick={logNow} disabled={locating}>
                <Icon name="locate" size={14} /> {locating ? 'מאתר…' : 'רישום מיקום עכשיו'}
              </button>
            </div>
            {autoOn && (
              <p className="muted small hint">נרשמים תאריך, שעה ומיקום GPS כל {LOG_EVERY_MIN} דקות כל עוד האפליקציה פתוחה במכשיר הזה.
                אם המסך כבה, הרישום הבא ייעשה מיד כשחוזרים לאפליקציה. הרישום נעצר מעצמו אחרי שעת ההגעה.</p>
            )}
            {log.length > 0 && (
              <ul className="log-list">
                {log.map((e) => (
                  <li key={e.id}>
                    <span className="log-time" title={e.auto ? 'נרשם אוטומטית' : 'נרשם ידנית'}>
                      {e.at.slice(0, 10) !== (s.depart_at || '').slice(0, 10) && <span className="muted small">{formatDate(e.at)} </span>}
                      <b>{e.at.slice(11, 16)}</b>
                      {e.auto && <Icon name="repeat" size={11} />}
                    </span>
                    <span className="log-pos">
                      {e.lat != null && e.lon != null
                        ? <a href={mapUrl(e.lat, e.lon)} target="_blank" rel="noopener noreferrer" dir="ltr"
                            title={e.accuracy != null ? `דיוק ±${e.accuracy} מ׳` : undefined}>{fmtPosition(e.lat, e.lon)}</a>
                        : <span className="muted small">ללא מיקום</span>}
                      {e.speed_kn != null && <span className="muted small"> · {fmtNum(e.speed_kn)} {KN}</span>}
                    </span>
                    <EditText className="log-note" value={e.note} placeholder="הערה…"
                      onCommit={(v) => run(() => api.updateLog(e.id, v))}
                      onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLElement).blur()} />
                    <button className="icon-btn subtle" aria-label="מחיקת הרשומה"
                      onClick={() => confirm('למחוק את הרשומה?') && run(() => api.deleteLog(e.id))}>
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="drawer-section">
            <h4><Icon name="edit" size={16} /> יומן והערות</h4>
            <EditText multiline rows={5} value={s.notes || ''} placeholder="איך היה? מסלול, עגינה, ציוד שחסר, דברים לזכור…"
              onCommit={(v) => patch({ notes: v })} />
          </section>
        </div>

        {isNew && (
          <div className="drawer-foot">
            <button className="btn primary grow" onClick={() => {
              if (!draft.from_place && !draft.to_place) { toast('צריך למלא לפחות מאיפה יצאתם', 'error'); return; }
              ensureSaved();
            }} disabled={saving}>שמירת הפלגה</button>
            <button className="btn" onClick={closeSail}>ביטול</button>
          </div>
        )}
      </aside>
    </div>
  );
}

/** A new sail starts where the last one ended, now, with the current engine hours and the last skipper. */
function newDraft(sails: Sail[], hours: number | null): Draft {
  const last = sails.find((s) => s.depart_at) || sails[0];
  return {
    depart_at: nowLocal(),
    from_place: last?.to_place || '',
    to_place: '',
    engine_start: hours,
    notes: '',
    // Role comes from each person's card, so this picks whoever is marked skipper there
    crew: last ? last.crew.filter((p) => p.role === 'skipper') : [],
  };
}
