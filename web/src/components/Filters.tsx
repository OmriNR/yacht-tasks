import { useStore } from '../store';
import { PRIORITIES, TYPES } from '../types';
import { Icon } from './Icon';

export interface FilterValue {
  q: string;
  area: string;
  type: string;
  priority: string;
}
export const emptyFilter: FilterValue = { q: '', area: '', type: '', priority: '' };

export function applyFilter<T extends { title: string; description?: string; area: string; type?: string; priority?: number }>(
  items: T[], f: FilterValue,
) {
  const q = f.q.trim().toLowerCase();
  return items.filter((t) =>
    (!q || t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) || t.area.toLowerCase().includes(q))
    && (!f.area || t.area === f.area)
    && (!f.type || t.type === f.type)
    && (!f.priority || String(t.priority) === f.priority));
}

export default function Filters({ value, onChange, children }: {
  value: FilterValue; onChange: (v: FilterValue) => void; children?: React.ReactNode;
}) {
  const { areas } = useStore();
  const set = (k: keyof FilterValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    onChange({ ...value, [k]: e.target.value });
  const active = value.area || value.type || value.priority || value.q;
  return (
    <div className="filters">
      <div className="search">
        <Icon name="search" size={16} />
        <input type="search" placeholder="חיפוש…" value={value.q} onChange={set('q')} />
      </div>
      <select value={value.area} onChange={set('area')} className={value.area ? 'on' : ''} aria-label="מדור">
        <option value="">כל המדורים</option>
        {areas.map((a) => <option key={a}>{a}</option>)}
      </select>
      <select value={value.type} onChange={set('type')} className={value.type ? 'on' : ''} aria-label="סוג">
        <option value="">כל הסוגים</option>
        {TYPES.map((t) => <option key={t.name}>{t.name}</option>)}
      </select>
      <select value={value.priority} onChange={set('priority')} className={value.priority ? 'on' : ''} aria-label="עדיפות">
        <option value="">כל העדיפויות</option>
        {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      {active && <button className="btn link" onClick={() => onChange(emptyFilter)}>ניקוי</button>}
      {children}
    </div>
  );
}
