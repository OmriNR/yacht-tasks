import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { KN, NM, Sail, WEATHER, WIND_DIRS } from '../types';
import { fmtNum } from '../logic';
import { photoUrl } from '../api';
import { engineUsed, fmtDuration, fmtSailDate, initials, sailMinutes, sailTitle } from '../sails';
import { usePersisted } from './Board';
import { Icon } from './Icon';

export function WindArrow({ dir, size = 14 }: { dir: string | null; size?: number }) {
  const d = WIND_DIRS.find((w) => w.key === dir);
  if (!d) return null;
  // Wind is named for where it comes FROM, so the arrow points the way it blows
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="icon" aria-label={`רוח ${d.label}`}
      style={{ transform: `rotate(${d.deg + 180}deg)` }}>
      <path d="M12 3v18M6 9l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SailCard({ sail, onOpen }: { sail: Sail; onOpen: () => void }) {
  const { state } = useStore();
  const photos = state.photos.filter((p) => p.sail_id === sail.id).length;
  const faults = state.tasks.filter((t) => t.sail_id === sail.id).length;
  const people = sail.crew.map((p) => state.crew.find((c) => c.id === p.crew_id)).filter(Boolean);
  const mins = sailMinutes(sail);
  const weather = WEATHER.find((w) => w.key === sail.weather);
  return (
    <button className="sail-card" onClick={onOpen}>
      <div className="sail-cover">
        {sail.cover_photo_id
          ? <img src={photoUrl(sail.cover_photo_id, true)} alt="" loading="lazy" />
          : <div className="sail-cover-empty"><Icon name="sail" size={40} /></div>}
        {sail.depart_at && <span className="sail-date">{fmtSailDate(sail.depart_at)}</span>}
        {photos > 1 && <span className="sail-photos"><Icon name="camera" size={13} />{photos}</span>}
      </div>
      <div className="sail-body">
        <h4>{sailTitle(sail)}</h4>
        <div className="sail-stats">
          {mins != null && <span><Icon name="clock" size={14} />{fmtDuration(mins)}</span>}
          {sail.distance_nm != null && <span><Icon name="wave" size={14} />{fmtNum(sail.distance_nm)} {NM}</span>}
          {sail.wind_speed != null && <span><WindArrow dir={sail.wind_dir} /> {fmtNum(sail.wind_speed)} {KN}</span>}
          {weather && <span title={weather.label}>{weather.emoji}</span>}
          {faults > 0 && <span className="faults"><Icon name="alert" size={14} />{faults}</span>}
        </div>
        {people.length > 0 && (
          <div className="avatars">
            {people.slice(0, 5).map((c) => <span key={c!.id} className="avatar" title={c!.name}>{initials(c!.name)}</span>)}
            {people.length > 5 && <span className="avatar more">+{people.length - 5}</span>}
          </div>
        )}
      </div>
    </button>
  );
}

export default function Sails() {
  const { state, openSail } = useStore();
  const [q, setQ] = useState('');
  const [year, setYear] = usePersisted<{ y: string }>('sails-year', { y: '' });

  const years = useMemo(() => [...new Set(state.sails.map((s) => s.depart_at?.slice(0, 4)).filter(Boolean))].sort().reverse() as string[],
    [state.sails]);

  const sails = useMemo(() => {
    const s = q.trim().toLowerCase();
    return state.sails.filter((x) => (!year.y || x.depart_at?.startsWith(year.y)) && (!s
      || x.from_place.toLowerCase().includes(s) || x.to_place.toLowerCase().includes(s) || x.notes.toLowerCase().includes(s)
      || x.crew.some((p) => state.crew.find((c) => c.id === p.crew_id)?.name.toLowerCase().includes(s))));
  }, [state, q, year]);

  const totals = useMemo(() => ({
    nm: sails.reduce((a, s) => a + (s.distance_nm || 0), 0),
    minutes: sails.reduce((a, s) => a + (sailMinutes(s) || 0), 0),
    engine: sails.reduce((a, s) => a + (engineUsed(s) || 0), 0),
  }), [sails]);

  return (
    <div className="sails">
      <div className="sails-hero">
        <div>
          <span>הפלגות</span>
          <b>{sails.length}</b>
        </div>
        <div>
          <span>מיילים ימיים</span>
          <b>{fmtNum(Math.round(totals.nm))}</b>
        </div>
        <div>
          <span>שעות בים</span>
          <b>{fmtNum(Math.round(totals.minutes / 60))}</b>
        </div>
        <div>
          <span>שעות מנוע</span>
          <b>{fmtNum(Math.round(totals.engine * 10) / 10)}</b>
        </div>
      </div>

      <div className="filters">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="חיפוש לפי מקום, משתתף או הערה…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {years.length > 0 && (
          <select value={year.y} onChange={(e) => setYear({ y: e.target.value })} className={year.y ? 'on' : ''} aria-label="שנה">
            <option value="">כל השנים</option>
            {years.map((y) => <option key={y}>{y}</option>)}
          </select>
        )}
      </div>

      {sails.length > 0 ? (
        <div className="sail-grid">
          {sails.map((s) => <SailCard key={s.id} sail={s} onOpen={() => openSail(s.id)} />)}
        </div>
      ) : (
        <div className="empty sails-empty">
          <Icon name="sail" size={44} />
          <p>{state.sails.length ? 'לא נמצאו הפלגות' : 'עוד לא תועדו הפלגות'}</p>
          {!state.sails.length && <button className="btn primary" onClick={() => openSail('new')}><Icon name="plus" size={16} /> תיעוד הפלגה ראשונה</button>}
        </div>
      )}
      <p className="muted small hint">שעות המנוע והמיילים של הסירה מתעדכנים אוטומטית לפי היומן.</p>
    </div>
  );
}
