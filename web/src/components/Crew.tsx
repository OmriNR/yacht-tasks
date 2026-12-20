import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { CrewMember, CrewRole, ROLE_LABEL, Sail } from '../types';
import { api } from '../api';
import { COUNTRIES, ENGLISH_NAME, initials } from '../sails';
import { Icon } from './Icon';
import { DateInput } from './Fields';
import Modal from './Modal';

type Participant = Sail['crew'][number];

const missingPassport = (c: CrewMember) => !c.passport_no || !c.passport_country || !c.birth_year || !c.passport_expiry;

/** Many countries want a passport valid for 6 months after arrival, so warn well before it expires. */
export function passportWarning(c: Pick<CrewMember, 'passport_expiry'>, onDate: string) {
  if (!c.passport_expiry) return null;
  if (c.passport_expiry < onDate) return 'הדרכון פג תוקף';
  const sixMonths = new Date(`${onDate}T12:00:00`);
  sixMonths.setMonth(sixMonths.getMonth() + 6);
  if (c.passport_expiry < sixMonths.toISOString().slice(0, 10)) return 'הדרכון פג בתוך פחות מחצי שנה';
  return null;
}

const ROLE_ORDER: Record<CrewRole, number> = { skipper: 0, crew: 1, guest: 2 };
const byRole = (a: CrewMember, b: CrewMember) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name);

/**
 * The people on a sail. People are kept in a shared list so they're typed in only once, and each person's
 * role (skipper / crew / guest) is set on their card. `date` is the sail's date, for passport checks.
 */
export function CrewSection({ value, onChange, onExport, date }: {
  value: Participant[]; onChange: (v: Participant[]) => void; onExport?: () => void; date: string;
}) {
  const { state } = useStore();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<CrewMember | 'new' | null>(null);
  const rows = (value.map((p) => state.crew.find((c) => c.id === p.crew_id)).filter(Boolean) as CrewMember[]).sort(byRole);
  const year = new Date().getFullYear();
  const hasSkipper = rows.some((c) => c.role === 'skipper');
  const toList = (ids: number[]): Participant[] =>
    ids.map((crew_id) => ({ crew_id, role: state.crew.find((c) => c.id === crew_id)?.role || 'crew' }));
  const remove = (id: number) => onChange(value.filter((p) => p.crew_id !== id));

  return (
    <>
      {rows.length > 0 && (
        <ul className="crew-list">
          {rows.map((c) => {
            const warning = passportWarning(c, date);
            return (
            <li key={c.id}>
              <span className={`avatar role-${c.role}`}>{initials(c.name)}</span>
              <button className="crew-who" onClick={() => setEditing(c)} title="עריכת פרטים">
                <b dir="ltr">{c.name}</b>
                <span className="muted small">
                  {[c.passport_country, c.birth_year && `${year - c.birth_year}`].filter(Boolean).join(' · ') || 'חסרים פרטי דרכון'}
                  {warning ? <> · <span className="danger-text">{warning}</span></>
                    : missingPassport(c) && c.passport_country && <> · <span className="warn">חסרים פרטים</span></>}
                </span>
              </button>
              <span className={`role-badge role-${c.role}`}>{ROLE_LABEL[c.role]}</span>
              <button className="icon-btn subtle" onClick={() => remove(c.id)} aria-label="הסרה מההפלגה"><Icon name="close" size={14} /></button>
            </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && !hasSkipper && <p className="muted small hint"><span className="warn">לא נבחר סקיפר.</span></p>}
      <div className="crew-actions">
        <button className="btn small" onClick={() => setPicking(true)}><Icon name="plus" size={14} /> הוספת משתתפים</button>
        {onExport && rows.length > 0 && (
          <button className="btn small" onClick={onExport} title="לשימוש מול המרינה / ביקורת גבולות">
            <Icon name="download" size={14} /> רשימת צוות (CSV)
          </button>
        )}
      </div>
      {picking && (
        <CrewPicker selected={value.map((p) => p.crew_id)} onClose={() => setPicking(false)} onNew={() => { setPicking(false); setEditing('new'); }}
          onDone={(ids) => {
            onChange(toList(ids));
            setPicking(false);
          }} />
      )}
      {editing && (
        <CrewDialog person={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)}
          onCreated={(c) => onChange([...value, { crew_id: c.id, role: c.role }])} />
      )}
    </>
  );
}

function CrewPicker({ selected, onDone, onNew, onClose }: {
  selected: number[]; onDone: (ids: number[]) => void; onNew: () => void; onClose: () => void;
}) {
  const { state } = useStore();
  const [sel, setSel] = useState<number[]>(selected);
  const [q, setQ] = useState('');
  // People who sailed most often first
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    for (const s of state.sails) for (const p of s.crew) m.set(p.crew_id, (m.get(p.crew_id) || 0) + 1);
    return m;
  }, [state.sails]);
  const list = state.crew
    .filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || a.name.localeCompare(b.name));
  const toggle = (id: number) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);

  return (
    <Modal title="משתתפים בהפלגה" onClose={onClose}>
      {state.crew.length > 6 && (
        <div className="search"><Icon name="search" size={16} />
          <input type="search" placeholder="חיפוש…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
      )}
      <div className="picker-list">
        {list.map((c) => (
          <label key={c.id} className={`picker-row ${sel.includes(c.id) ? 'on' : ''}`}>
            <input type="checkbox" checked={sel.includes(c.id)} onChange={() => toggle(c.id)} />
            <span className="avatar">{initials(c.name)}</span>
            <span dir="ltr" className="grow">{c.name}</span>
            <span className={`role-badge role-${c.role}`}>{ROLE_LABEL[c.role]}</span>
            {counts.get(c.id) ? <span className="muted small">{counts.get(c.id)} הפלגות</span> : null}
          </label>
        ))}
        {!state.crew.length && <p className="muted small">עוד אין אנשים ברשימה.</p>}
      </div>
      <button className="btn link" onClick={onNew}><Icon name="plus" size={14} /> אדם חדש</button>
      <div className="modal-actions">
        <button className="btn primary" onClick={() => onDone(sel)}>אישור</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

export function CrewDialog({ person, onClose, onCreated }: {
  person?: CrewMember; onClose: () => void; onCreated?: (c: CrewMember) => void;
}) {
  const { run, toast } = useStore();
  const [f, setF] = useState({
    name: person?.name || '', passport_no: person?.passport_no || '', passport_country: person?.passport_country || '',
    birth_year: person?.birth_year ? String(person.birth_year) : '', phone: person?.phone || '', phone2: person?.phone2 || '',
    passport_expiry: person?.passport_expiry || '', role: person?.role || ('crew' as CrewRole),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const nameOk = !f.name.trim() || ENGLISH_NAME.test(f.name.trim());
  const expiryWarning = passportWarning({ passport_expiry: f.passport_expiry || null }, new Date().toISOString().slice(0, 10));

  const save = async () => {
    if (!f.name.trim()) { toast('חסר שם', 'error'); return; }
    if (!nameOk) { toast('את השם יש לכתוב באנגלית, כמו בדרכון', 'error'); return; }
    const body = { ...f, birth_year: f.birth_year ? Number(f.birth_year) : null, passport_expiry: f.passport_expiry || null };
    const saved = await run(() => (person ? api.updateCrew(person.id, body) : api.createCrew(body)), person ? 'הפרטים נשמרו' : undefined);
    if (!saved) return;
    if (!person) onCreated?.(saved);
    onClose();
  };
  const del = async () => {
    if (!person || !confirm(`למחוק את ${person.name} מרשימת האנשים? (יוסר גם מכל ההפלגות)`)) return;
    await run(() => api.deleteCrew(person.id), 'נמחק');
    onClose();
  };

  return (
    <Modal title={person ? 'פרטי משתתף' : 'משתתף חדש'} onClose={onClose}>
      <div className="segmented roles" role="radiogroup" aria-label="תפקיד">
        {(Object.keys(ROLE_LABEL) as CrewRole[]).map((r) => (
          <button key={r} role="radio" aria-checked={f.role === r} className={f.role === r ? 'active' : ''}
            onClick={() => setF({ ...f, role: r })}>{ROLE_LABEL[r]}</button>
        ))}
      </div>
      <div className="form-grid">
        <label className="field full">
          <span>שם מלא באנגלית (כמו בדרכון)</span>
          <input dir="ltr" value={f.name} onChange={set('name')} autoFocus={!person} placeholder="John Smith"
            className={nameOk ? '' : 'invalid'} autoComplete="off" />
          {!nameOk && <span className="warn small">אותיות באנגלית בלבד</span>}
        </label>
        <label className="field">
          <span>מספר דרכון</span>
          <input dir="ltr" value={f.passport_no} onChange={set('passport_no')} autoComplete="off" />
        </label>
        <label className="field">
          <span>מדינת הדרכון</span>
          <input dir="ltr" list="countries-dl" value={f.passport_country} onChange={set('passport_country')} placeholder="Israel" />
          <datalist id="countries-dl">{COUNTRIES.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="field">
          <span>תוקף הדרכון</span>
          <DateInput value={f.passport_expiry} onChange={(v) => setF((x) => ({ ...x, passport_expiry: v }))} aria-label="תוקף הדרכון" />
          {expiryWarning && <span className="danger-text small">{expiryWarning}</span>}
        </label>
        <label className="field">
          <span>שנת לידה</span>
          <input type="number" inputMode="numeric" min={1900} max={new Date().getFullYear()} value={f.birth_year} onChange={set('birth_year')} />
        </label>
        <label className="field">
          <span>טלפון (לא חובה)</span>
          <input dir="ltr" type="tel" value={f.phone} onChange={set('phone')} />
        </label>
        <label className="field">
          <span>טלפון נוסף (לא חובה)</span>
          <input dir="ltr" type="tel" value={f.phone2} onChange={set('phone2')} placeholder="איש קשר לחירום, עבודה…" />
        </label>
      </div>
      <div className="modal-actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
        {person && <button className="btn danger ms-auto" onClick={del}>מחיקה</button>}
      </div>
    </Modal>
  );
}
