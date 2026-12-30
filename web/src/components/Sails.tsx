import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { KN, NM, WEATHER } from '../types';
import { fmtNum } from '../logic';
import { photoUrl } from '../api';
import { fmtDuration, fmtSailDate, initials, sailTitle, Voyage } from '../sails';
import { usePersisted } from './Board';
import { Icon } from './Icon';

function VoyageCard({ voyage: v, onOpen }: { voyage: Voyage; onOpen: () => void }) {
  const { state } = useStore();
  const { legs } = v;
  const onVoyage = (x: { sail_id: number | null }) => legs.some((l) => l.id === x.sail_id);
  const photos = state.photos.filter(onVoyage).length;
  const faults = state.tasks.filter(onVoyage).length;
  const cover = legs.find((l) => l.cover_photo_id)?.cover_photo_id;
  const people = [...new Set(legs.flatMap((l) => l.crew.map((p) => p.crew_id)))]
    .map((id) => state.crew.find((c) => c.id === id)).filter(Boolean);
  const weather = legs.length === 1 ? WEATHER.find((w) => w.key === legs[0].weather) : undefined;
  return (
    <button className="sail-card" onClick={onOpen}>
      <div className="sail-cover">
        {cover
          ? <img src={photoUrl(cover, true)} alt="" loading="lazy" />
          : <div className="sail-cover-empty"><Icon name="sail" size={40} /></div>}
        <span className="sail-number" title={`הפלגה מספר ${v.number}`}>#{v.number}</span>
        {v.depart_at && <span className="sail-date">{fmtSailDate(v.depart_at)}</span>}
        {photos > 1 && <span className="sail-photos"><Icon name="camera" size={13} />{photos}</span>}
      </div>
      <div className="sail-body">
        <div>
          {v.title && <h4>{v.title}</h4>}
          {v.title ? <div className="sail-route">{sailTitle(v)}</div> : <h4>{sailTitle(v)}</h4>}
        </div>
        <div className="sail-stats">
          {legs.length > 1 && <span><Icon name="pin" size={14} />{legs.length} לגים</span>}
          {v.minutes != null && <span><Icon name="clock" size={14} />{fmtDuration(v.minutes)}</span>}
          {v.distance != null && <span><Icon name="wave" size={14} />{fmtNum(v.distance)} {NM}</span>}
          {v.speed != null && <span title="מהירות ממוצעת"><Icon name="gauge" size={14} />{fmtNum(v.speed)} {KN}</span>}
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
  const { state, voyages, openSail } = useStore();
  const [q, setQ] = useState('');
  const [year, setYear] = usePersisted<{ y: string }>('sails-year', { y: '' });

  const years = useMemo(() => [...new Set(voyages.map((v) => v.depart_at?.slice(0, 4)).filter(Boolean))].sort().reverse() as string[],
    [voyages]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return voyages.filter((v) => (!year.y || v.depart_at?.startsWith(year.y)) && (!s
      || v.title.toLowerCase().includes(s)
      || v.legs.some((x) => x.from_place.toLowerCase().includes(s) || x.to_place.toLowerCase().includes(s)
        || x.notes.toLowerCase().includes(s)
        || x.crew.some((p) => state.crew.find((c) => c.id === p.crew_id)?.name.toLowerCase().includes(s)))));
  }, [state.crew, voyages, q, year]);

  const totals = useMemo(() => ({
    nm: shown.reduce((a, v) => a + (v.distance || 0), 0),
    minutes: shown.reduce((a, v) => a + (v.minutes || 0), 0),
    engine: shown.reduce((a, v) => a + (v.engine || 0), 0),
  }), [shown]);

  return (
    <div className="sails">
      <div className="sails-hero">
        <div>
          <span>הפלגות</span>
          <b>{shown.length}</b>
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
          <input type="search" placeholder="חיפוש לפי כותרת, מקום, משתתף או הערה…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {years.length > 0 && (
          <select value={year.y} onChange={(e) => setYear({ y: e.target.value })} className={year.y ? 'on' : ''} aria-label="שנה">
            <option value="">כל השנים</option>
            {years.map((y) => <option key={y}>{y}</option>)}
          </select>
        )}
      </div>

      {shown.length > 0 ? (
        <div className="sail-grid">
          {shown.map((v) => <VoyageCard key={v.id} voyage={v} onOpen={() => openSail(v.legs[0].id)} />)}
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
