import { CrewMember, Sail, VoyageRow } from './types';

/** Minutes between departure and arrival, or null when either is missing. */
export function sailMinutes(s: Pick<Sail, 'depart_at' | 'arrive_at'>) {
  if (!s.depart_at || !s.arrive_at) return null;
  const m = (new Date(s.arrive_at).getTime() - new Date(s.depart_at).getTime()) / 60000;
  return m >= 0 ? Math.round(m) : null;
}

export function fmtDuration(min: number | null) {
  if (min == null) return '';
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} דק׳`;
  return m ? `${h}:${String(m).padStart(2, '0')} ש׳` : `${h} ש׳`;
}

export const engineUsed = (s: Sail) =>
  s.engine_start != null && s.engine_end != null ? Math.max(0, s.engine_end - s.engine_start) : null;

export function fmtSailDate(iso: string | null, withTime = false) {
  if (!iso) return '';
  const d = new Date(iso);
  const date = d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: 'numeric' });
  return withTime ? `${date} · ${iso.slice(11, 16)}` : date;
}

export const sailTitle = (s: Pick<Sail, 'from_place' | 'to_place'>) =>
  s.from_place && s.to_place ? (s.from_place === s.to_place ? `${s.from_place} (הלוך-חזור)` : `${s.from_place} ← ${s.to_place}`)
    : s.from_place || s.to_place || 'הפלגה';

/** A leg's average speed: as entered, or else distance over time. */
export function legSpeed(s: Pick<Sail, 'avg_speed' | 'distance_nm' | 'depart_at' | 'arrive_at'>) {
  if (s.avg_speed != null) return s.avg_speed;
  const mins = sailMinutes(s);
  return mins && s.distance_nm ? s.distance_nm / (mins / 60) : null;
}

/** A voyage with its legs in order and their totals (null = not recorded on any leg). */
export interface Voyage extends VoyageRow {
  /** 1 = the earliest voyage. Follows the departure dates, so adding an older voyage shifts the later ones. */
  number: number;
  legs: Sail[];
  depart_at: string | null;
  from_place: string;
  to_place: string;
  minutes: number | null;
  distance: number | null;
  engine: number | null;
  speed: number | null;
}

const sum = (list: (number | null)[]) => {
  const known = list.filter((n): n is number => n != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

/** Undated ones go last, in the order they were added. */
const byDeparture = (a: { depart_at: string | null; id: number }, b: { depart_at: string | null; id: number }) =>
  (a.depart_at || '9').localeCompare(b.depart_at || '9') || a.id - b.id;

/** Average speed over several legs, weighted by how long each one took (when that's known). */
function voyageSpeed(legs: Sail[]) {
  const known = legs.map((l) => ({ speed: legSpeed(l), mins: sailMinutes(l) }))
    .filter((x): x is { speed: number; mins: number | null } => x.speed != null);
  if (!known.length) return null;
  const timed = known.filter((x) => x.mins);
  if (!timed.length) return known.reduce((a, x) => a + x.speed, 0) / known.length;
  return timed.reduce((a, x) => a + x.speed * x.mins!, 0) / timed.reduce((a, x) => a + x.mins!, 0);
}

/** Put the voyages together from their legs and number them. Returns the latest first. */
export function buildVoyages(rows: VoyageRow[], sails: Sail[]): Voyage[] {
  const byVoyage = new Map<number, Sail[]>();
  for (const s of sails) byVoyage.set(s.voyage_id, [...(byVoyage.get(s.voyage_id) || []), s]);
  return rows.filter((v) => byVoyage.has(v.id)).map((v) => {
    const legs = byVoyage.get(v.id)!.sort(byDeparture);
    const last = legs[legs.length - 1];
    return {
      ...v,
      number: 0,
      legs,
      depart_at: legs[0].depart_at,
      from_place: legs[0].from_place,
      // A last leg with no destination yet: the voyage has got as far as where that leg starts
      to_place: last.to_place || (legs.length > 1 ? last.from_place : ''),
      minutes: sum(legs.map(sailMinutes)),
      distance: sum(legs.map((l) => l.distance_nm)),
      engine: sum(legs.map(engineUsed)),
      speed: voyageSpeed(legs),
    };
  }).sort(byDeparture).map((v, i) => ({ ...v, number: i + 1 })).reverse();
}

/** "#3 · 12 ביוני 2026 · אשקלון ← לרנקה": tells a leg apart in links and pick-lists. */
export const legLabel = (s: Sail, voyages: Voyage[]) => {
  const v = voyages.find((x) => x.id === s.voyage_id);
  return [v && `#${v.number}`, fmtSailDate(s.depart_at), sailTitle(s)].filter(Boolean).join(' · ');
};

/** Now, as a local 'YYYY-MM-DDTHH:MM' rounded down to 5 minutes. */
export function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - (d.getMinutes() % 5), 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

export const ENGLISH_NAME = /^[A-Za-z][A-Za-z .'-]*$/;

/** English country names for the passport-country suggestions (free text is still allowed). */
export const COUNTRIES = (() => {
  const dn = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const skip = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ', 'AC', 'CP', 'DG', 'EA', 'IC', 'TA', 'XK']);
  const out: string[] = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      if (skip.has(code)) continue;
      const name = dn.of(code);
      if (name && name !== code) out.push(name);
    }
  }
  return [...new Set(out)].sort();
})();

/** A crew list for the marina / border control, as a CSV that opens correctly in Excel. */
export function crewCsv(sail: Sail, crew: CrewMember[]) {
  const roles = { skipper: 'Skipper', crew: 'Crew', guest: 'Guest' };
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const order = { skipper: 0, crew: 1, guest: 2 };
  const rows = [['#', 'Name', 'Passport No.', 'Passport Country', 'Passport Expiry', 'Birth Year', 'Role']];
  sail.crew
    .map((p) => crew.find((x) => x.id === p.crew_id))
    .filter((c): c is CrewMember => !!c)
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name))
    .forEach((c, i) => rows.push([String(i + 1), c.name, c.passport_no, c.passport_country, c.passport_expiry ?? '',
      String(c.birth_year ?? ''), roles[c.role]]));
  const csv = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `crew-list-${(sail.depart_at || '').slice(0, 10) || 'sail'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
