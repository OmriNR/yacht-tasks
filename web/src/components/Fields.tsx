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
