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

/** A date (or date + time) value is complete once its year has 4 digits and is plausible. */
const completeDate = (v: string) => /^(19|20)\d{2}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v);

/**
 * Date / date-time input that saves only complete dates: while the year is being typed the browser reports
 * values like 0002-12-18, which must not be saved (the reload would also overwrite what's being typed).
 * Saves shortly after a complete date is entered (picker or keyboard), and on leaving the field.
 */
export function EditDate({ value, onCommit, time, ...rest }: {
  value: string | null | undefined; onCommit: (v: string | null) => void; time?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [v, setV] = useState(value || '');
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (!focused.current) setV(value || ''); }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (next: string) => {
    clearTimeout(timer.current);
    if (next === (value || '')) return;
    if (next === '') onCommit(null);
    else if (completeDate(next)) onCommit(next);
  };
  return (
    <input {...rest} type={time ? 'datetime-local' : 'date'} value={v}
      onFocus={() => { focused.current = true; }}
      onChange={(e) => {
        const next = e.target.value;
        setV(next);
        clearTimeout(timer.current);
        if (completeDate(next) || next === '') timer.current = setTimeout(() => commit(next), 800);
      }}
      onBlur={() => {
        focused.current = false;
        if (completeDate(v) || v === '') commit(v);
        else setV(value || ''); // incomplete: put back the saved value
      }} />
  );
}
