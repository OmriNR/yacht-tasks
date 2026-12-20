import { useEffect, useRef, useState } from 'react';

/** Text input that keeps its own value while typing and only saves when it loses focus. */
export function EditText({ value, onCommit, multiline, ...rest }: {
  value: string; onCommit: (v: string) => void; multiline?: boolean; rows?: number;
} & Omit<React.InputHTMLAttributes<HTMLInputElement & HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setV(value); }, [value]);
  const props = {
    ...rest,
    value: v,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV(e.target.value),
    onFocus: () => { focused.current = true; },
    onBlur: () => { focused.current = false; if (v !== value) onCommit(v); },
  };
  return multiline ? <textarea {...props} /> : <input {...props} />;
}

export function EditNum({ value, onCommit, ...rest }: { value: number | null | undefined; onCommit: (v: number | null) => void }
  & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <EditText {...rest} type="number" inputMode="decimal" value={value == null ? '' : String(value)}
      onCommit={(s) => onCommit(s.trim() === '' ? null : Number(s))} />
  );
}

type Part = 'd' | 'm' | 'y' | 'h' | 'n';
type Parts = Record<Part, string>;
const LEN: Record<Part, number> = { d: 2, m: 2, y: 4, h: 2, n: 2 };
const HOLDER: Record<Part, string> = { d: 'dd', m: 'mm', y: 'yyyy', h: 'hh', n: 'mm' };
const LABEL: Record<Part, string> = { d: 'יום', m: 'חודש', y: 'שנה', h: 'שעה', n: 'דקות' };
/** The first digit after which a part can't take a second one (e.g. a day starting with 4 must be 04). */
const MAX_FIRST: Partial<Record<Part, number>> = { d: 3, m: 1, h: 2, n: 5 };

const pad = (v: string) => v.padStart(2, '0');

function split(v: string | null | undefined): Parts {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v || '');
  return m ? { y: m[1], m: m[2], d: m[3], h: m[4] || '', n: m[5] || '' } : { d: '', m: '', y: '', h: '', n: '' };
}

/**
 * The value the parts spell, '' when all are empty, or null while it's incomplete or not a real date.
 * A two-digit year means 20xx when `finish` is set (on leaving the field).
 */
function join(p: Parts, time: boolean, finish = false): string | null {
  const used: Part[] = time ? ['d', 'm', 'y', 'h', 'n'] : ['d', 'm', 'y'];
  if (used.every((k) => !p[k])) return '';
  let y = p.y;
  if (finish && y.length === 2) y = `20${y}`;
  if (!p.d || !p.m || !/^(19|20)\d{2}$/.test(y)) return null;
  const d = Number(p.d), mo = Number(p.m);
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Number(y), mo, 0).getDate()) return null;
  const date = `${y}-${pad(p.m)}-${pad(p.d)}`;
  if (!time) return date;
  // A date without a time is taken as midnight
  if (!p.h && !p.n) return finish ? `${date}T00:00` : null;
  const h = Number(p.h || 0), n = Number(p.n || 0);
  if (h > 23 || n > 59) return null;
  return `${date}T${pad(p.h || '0')}:${pad(p.n || '0')}`;
}

/**
 * Date (or date + time) field shown as dd / mm / yyyy whatever the browser's language, with a calendar button.
 * Each part is its own box, so Tab / Shift+Tab move between them; typing a full part moves on by itself, and
 * Backspace in an empty part goes back. onChange gets only complete, real dates ('' when cleared), never the
 * half-typed values in between. A part-typed value that is left is put back to the last good one.
 */
export function DateInput({ value, onChange, onBlur, time, min, max, autoFocus, className, ...aria }: {
  value: string | null | undefined; onChange: (v: string, picked: boolean) => void; onBlur?: () => void; time?: boolean;
  min?: string; max?: string; autoFocus?: boolean; className?: string; 'aria-label'?: string;
}) {
  const [p, setP] = useState<Parts>(() => split(value));
  const focused = useRef(false);
  const reported = useRef(value || '');
  const refs = useRef<Partial<Record<Part, HTMLInputElement | null>>>({});
  const picker = useRef<HTMLInputElement>(null);
  const order: Part[] = time ? ['d', 'm', 'y', 'h', 'n'] : ['d', 'm', 'y'];

  useEffect(() => {
    if (!focused.current) {
      setP(split(value));
      reported.current = value || '';
    }
  }, [value]);

  const report = (next: Parts, finish = false, picked = false) => {
    const v = join(next, !!time, finish);
    if (v != null && v !== reported.current) {
      reported.current = v;
      onChange(v, picked);
    }
    return v;
  };

  const move = (k: Part, dir: 1 | -1, caretEnd = false) => {
    const el = refs.current[order[order.indexOf(k) + dir]];
    if (!el) return false;
    el.focus();
    if (caretEnd) requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
    else el.select();
    return true;
  };

  const type = (k: Part, raw: string) => {
    // Typing into a full part starts it over with the new digit, like the browser's own date fields
    let v = raw.replace(/\D/g, '');
    if (v.length > LEN[k]) v = v.slice(p[k].length).slice(0, LEN[k]) || v.slice(-LEN[k]);
    let done = v.length === LEN[k];
    const first = MAX_FIRST[k];
    if (first != null && v.length === 1 && Number(v) > first) { v = `0${v}`; done = true; }
    const next = { ...p, [k]: v };
    setP(next);
    report(next);
    if (done) move(k, 1);
  };

  const key = (k: Part) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
    const atEnd = el.selectionStart === el.value.length;
    if (e.key === 'Backspace' && !el.value) {
      if (move(k, -1, true)) e.preventDefault();
    } else if (['/', '.', '-', ':', ' '].includes(e.key)) {
      e.preventDefault();
      if (el.value) {
        if (el.value.length === 1 && LEN[k] === 2) type(k, pad(el.value));
        else move(k, 1);
      }
    } else if (e.key === 'ArrowLeft' && atStart) {
      if (move(k, -1, true)) e.preventDefault();
    } else if (e.key === 'ArrowRight' && atEnd) {
      if (move(k, 1)) e.preventDefault();
    }
  };

  const leave = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    focused.current = false;
    const v = report(p, true);
    // Incomplete or not a real date: show the last good value again
    setP(split(v == null ? reported.current : v));
    onBlur?.();
  };

  const full = join(p, !!time);
  const filled = order.every((k) => p[k].length === LEN[k]);
  const pickerValue = join(p, !!time, true) || '';

  const box = (k: Part) => (
    <input key={k} ref={(el) => { refs.current[k] = el; }} className={`dp dp-${k}`} value={p[k]} placeholder={HOLDER[k]}
      inputMode="numeric" autoComplete="off" aria-label={`${aria['aria-label'] ? `${aria['aria-label']}: ` : ''}${LABEL[k]}`}
      autoFocus={autoFocus && k === 'd'}
      onChange={(e) => type(k, e.target.value)} onKeyDown={key(k)} onFocus={(e) => e.target.select()} />
  );

  return (
    <div className={`date-input ${filled && full == null ? 'invalid' : ''} ${className || ''}`} dir="ltr"
      onFocus={() => { focused.current = true; }} onBlur={leave}>
      {box('d')}<span className="dp-sep">/</span>{box('m')}<span className="dp-sep">/</span>{box('y')}
      {time && <><span className="dp-gap" />{box('h')}<span className="dp-sep">:</span>{box('n')}</>}
      <button type="button" className="dp-cal" tabIndex={-1} aria-label="בחירה מלוח שנה" title="לוח שנה"
        onClick={() => {
          const el = picker.current;
          if (!el) return;
          try { el.showPicker(); } catch { el.focus(); el.click(); }
        }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v16H4zM4 10h16M9 3v4M15 3v4" /></svg>
      </button>
      <input ref={picker} className="dp-native" type={time ? 'datetime-local' : 'date'} tabIndex={-1} aria-hidden="true"
        value={pickerValue} min={min} max={max}
        onChange={(e) => {
          const next = split(e.target.value);
          if (!e.target.value) return;
          setP(next);
          report(next, true, true);
        }} />
    </div>
  );
}

/**
 * A date / date-time field that saves when it's left (or right away when a date is picked from the calendar),
 * so a date being typed is never saved half-way.
 */
export function EditDate({ value, onCommit, time, min, max, autoFocus, ...aria }: {
  value: string | null | undefined; onCommit: (v: string | null) => void; time?: boolean;
  min?: string; max?: string; autoFocus?: boolean; 'aria-label'?: string;
}) {
  const pending = useRef<string | null>(null);
  const commit = () => {
    const v = pending.current;
    pending.current = null;
    if (v != null && v !== (value || '')) onCommit(v || null);
  };
  return (
    <DateInput value={value} time={time} min={min} max={max} autoFocus={autoFocus} {...aria}
      onChange={(v, picked) => { pending.current = v; if (picked) commit(); }}
      onBlur={commit} />
  );
}
