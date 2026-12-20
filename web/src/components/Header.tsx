import { useState } from 'react';
import { TABS, Tab } from '../App';
import { useStore } from '../store';
import { HOURS, MeterKey, NM } from '../types';
import { fmtNum, formatDate } from '../logic';
import { api } from '../api';
import { Icon } from './Icon';
import Modal from './Modal';
import { useAutoLogSail } from '../autolog';

export default function Header({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const { state, openSail } = useStore();
  const [editing, setEditing] = useState<MeterKey | null>(null);
  const logging = useAutoLogSail();
  const m = state.meters;
  return (
    <header className="header">
      <div className="brand">
        <img src="/icon.svg" alt="" width={30} height={30} />
        <span>יומן הסירה</span>
      </div>
      <nav className="top-nav">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            <Icon name={t.icon} size={16} />
            {t.label}
          </button>
        ))}
      </nav>
      <div className="meters">
        {logging && (
          <button className="gps-chip" onClick={() => openSail(logging)} title="רישום מיקום אוטומטי פעיל — לחיצה פותחת את ההפלגה">
            <span className="live-dot" /> GPS
          </button>
        )}
        <MeterChip icon="gauge" label="שעות מנוע" unit={HOURS} value={m.engine_hours.value} onClick={() => setEditing('engine_hours')} />
        <MeterChip icon="wave" label="מיילים ימיים" unit={NM} value={m.nm.value} onClick={() => setEditing('nm')} />
      </div>
      <button className="icon-btn logout-btn" title="התנתקות" aria-label="התנתקות"
        onClick={async () => { if (confirm('להתנתק?')) { await api.logout().catch(() => {}); location.reload(); } }}>
        <Icon name="logout" size={18} />
      </button>
      {editing && <MeterDialog meterKey={editing} onClose={() => setEditing(null)} />}
    </header>
  );
}

function MeterChip({ icon, label, unit, value, onClick }: {
  icon: string; label: string; unit: string; value: number | null; onClick: () => void;
}) {
  return (
    <button className={`meter-chip ${value == null ? 'unset' : ''}`} onClick={onClick} title={`עדכון ${label}`}>
      <Icon name={icon} size={16} />
      <b>{value == null ? '—' : fmtNum(value)}</b>
      <span>{unit}</span>
    </button>
  );
}

export function MeterDialog({ meterKey, onClose }: { meterKey: MeterKey; onClose: () => void }) {
  const { state, run } = useStore();
  const cur = state.meters[meterKey];
  const [val, setVal] = useState(cur.value != null ? String(cur.value) : '');
  const label = meterKey === 'engine_hours' ? 'שעות מנוע' : 'מיילים ימיים (מונה כולל)';
  const save = async () => {
    const n = Number(val);
    if (val === '' || !Number.isFinite(n)) return;
    if (cur.value != null && n < cur.value && !confirm('הערך החדש נמוך מהקודם. לשמור בכל זאת?')) return;
    await run(() => api.setMeter(meterKey, n), 'המונה עודכן');
    onClose();
  };
  return (
    <Modal title={`עדכון ${label}`} onClose={onClose}>
      <label className="field">
        <span>קריאה נוכחית ({meterKey === 'engine_hours' ? HOURS : NM})</span>
        <input type="number" inputMode="decimal" autoFocus value={val} onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      {cur.updated_at && <p className="muted small">עודכן לאחרונה: {formatDate(cur.updated_at)}{cur.value != null && ` · ${fmtNum(cur.value)}`}</p>}
      <p className="muted small">משימות שחוזרות לפי {meterKey === 'engine_hours' ? 'שעות מנוע' : 'מיילים'} מחושבות לפי הקריאה הזו.</p>
      <div className="modal-actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
