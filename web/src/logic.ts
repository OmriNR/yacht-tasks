import { Currency, CURRENCY_SYMBOL, EVENT_LABEL, FAULT_TYPES, HOURS, Meters, NM, Settings, Task, UNIT_LABEL } from './types';

export const isRecurring = (t: Task) => !!((t.rec_every && t.rec_unit) || t.rec_hours || t.rec_nm || t.rec_event);

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysUntil(iso: string) {
  const a = new Date(`${todayIso()}T12:00:00`).getTime();
  const b = new Date(`${iso.slice(0, 10)}T12:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

export function formatDate(iso: string | null) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export const fmtNum = (n: number) => n.toLocaleString('he-IL', { maximumFractionDigits: 1 });

export const fmtMoney = (n: number, cur: Currency = 'ILS') =>
  `${CURRENCY_SYMBOL[cur]}${n.toLocaleString('he-IL', { maximumFractionDigits: 2 })}`;

/**
 * A task's cost in the given currency. In shekels this is the locked value (euros at the rate of the day
 * they were entered); other conversions use the app's euro rate.
 */
export function costIn(t: Pick<Task, 'cost' | 'currency' | 'cost_ils'>, to: Currency, s: Settings) {
  if (t.cost == null) return 0;
  if (t.currency === to) return t.cost;
  if (to === 'ILS') return t.cost_ils ?? convert(t.cost, t.currency, 'ILS', s);
  return convert(t.cost_ils ?? t.cost, 'ILS', to, s);
}

/** Convert an amount to the given currency using the stored euro rate. */
export function convert(n: number, from: Currency, to: Currency, s: Settings) {
  if (from === to) return n;
  return from === 'EUR' ? n * s.eur_rate : n / s.eur_rate;
}

export function recurrenceLabel(t: Task) {
  if (t.rec_event) return EVENT_LABEL[t.rec_event];
  const parts: string[] = [];
  if (t.rec_every && t.rec_unit) {
    parts.push(t.rec_every === 1
      ? { days: 'כל יום', weeks: 'כל שבוע', months: 'כל חודש', years: 'כל שנה' }[t.rec_unit]
      : `כל ${t.rec_every} ${UNIT_LABEL[t.rec_unit]}`);
  }
  if (t.rec_hours) parts.push(`כל ${fmtNum(t.rec_hours)} ${HOURS}`);
  if (t.rec_nm) parts.push(`כל ${fmtNum(t.rec_nm)} ${NM}`);
  return parts.join(' או ');
}

export type DueState = 'overdue' | 'soon' | 'ok' | 'event' | 'unknown' | 'none';
export interface DueInfo {
  state: DueState;
  label: string;
  /** 0..1 how much of the interval has elapsed, when known */
  progress?: number;
}

const SOON_DAYS = 30;
const SOON_HOURS = 25;
const SOON_NM = 100;

function relDays(days: number) {
  if (days === 0) return 'היום';
  if (days === 1) return 'מחר';
  if (days === -1) return 'אתמול';
  const abs = Math.abs(days);
  const txt = abs >= 60 ? `${Math.round(abs / 30)} חודשים` : `${abs} ימים`;
  return days < 0 ? `באיחור ${txt}` : `בעוד ${txt}`;
}

/** Works out how urgent an open task is, from its due date and/or meter targets. */
export function dueInfo(t: Task, meters: Meters): DueInfo {
  if (t.status === 'done') return { state: 'none', label: '' };
  if (t.rec_event) return { state: 'event', label: EVENT_LABEL[t.rec_event] };

  type Part = { state: DueState; label: string; score: number; progress?: number };
  const parts: Part[] = [];

  if (t.due_date) {
    const d = daysUntil(t.due_date);
    const span = t.rec_every && t.rec_unit
      ? t.rec_every * { days: 1, weeks: 7, months: 30, years: 365 }[t.rec_unit] : undefined;
    parts.push({
      state: d < 0 ? 'overdue' : d <= SOON_DAYS ? 'soon' : 'ok',
      label: relDays(d),
      score: d / SOON_DAYS,
      progress: span ? 1 - d / span : undefined,
    });
  } else if (t.rec_every && t.rec_unit) {
    parts.push({ state: 'soon', label: 'טרם בוצע', score: 0 });
  }

  const hours = meters.engine_hours.value;
  if (t.due_hours != null && hours != null) {
    const left = t.due_hours - hours;
    parts.push({
      state: left < 0 ? 'overdue' : left <= SOON_HOURS ? 'soon' : 'ok',
      label: left < 0 ? `חריגה ${fmtNum(-left)} ${HOURS}` : `עוד ${fmtNum(left)} ${HOURS}`,
      score: left / SOON_HOURS,
      progress: t.rec_hours ? 1 - left / t.rec_hours : undefined,
    });
  } else if (t.rec_hours) {
    parts.push({ state: 'unknown', label: hours == null ? `חסרה קריאת ${HOURS}` : `לא נקבע יעד ${HOURS}`, score: 5 });
  }

  const nm = meters.nm.value;
  if (t.due_nm != null && nm != null) {
    const left = t.due_nm - nm;
    parts.push({
      state: left < 0 ? 'overdue' : left <= SOON_NM ? 'soon' : 'ok',
      label: left < 0 ? `חריגה ${fmtNum(-left)} ${NM}` : `עוד ${fmtNum(left)} ${NM}`,
      score: left / SOON_NM,
      progress: t.rec_nm ? 1 - left / t.rec_nm : undefined,
    });
  } else if (t.rec_nm) {
    parts.push({ state: 'unknown', label: nm == null ? `חסרה קריאת ${NM}` : `לא נקבע יעד ${NM}`, score: 5 });
  }

  if (!parts.length) return { state: 'none', label: '' };
  const rank: Record<DueState, number> = { overdue: 0, soon: 1, unknown: 2, ok: 3, event: 4, none: 5 };
  parts.sort((a, b) => rank[a.state] - rank[b.state] || a.score - b.score);
  const p = parts[0];
  return { state: p.state, label: p.label, progress: p.progress };
}

/** Recurring tasks only show on the board when they need attention soon. */
export function needsAttention(t: Task, meters: Meters) {
  if (!isRecurring(t) || t.status !== 'new') return true;
  const s = dueInfo(t, meters).state;
  return s === 'overdue' || s === 'soon';
}

export function sortTasks(tasks: Task[], meters: Meters) {
  const dueRank = (t: Task) => ({ overdue: 0, soon: 1, unknown: 2, ok: 3, event: 3, none: 3 })[dueInfo(t, meters).state];
  return [...tasks].sort((a, b) =>
    a.priority - b.priority || dueRank(a) - dueRank(b)
    // Completed tasks: the last one completed first
    || (b.completed_at || b.updated_at).localeCompare(a.completed_at || a.updated_at)
    || b.updated_at.localeCompare(a.updated_at));
}

/** The day a fault happened: as recorded, or else the day it was opened. */
export const faultDate = (t: Task) => t.fault_date || t.created_at.slice(0, 10);

/** Open faults before fixed ones; in each group the most severe type first, then the newest. */
export function sortFaults(faults: Task[]) {
  const severity = (t: Task) => (FAULT_TYPES.includes(t.type) ? FAULT_TYPES.indexOf(t.type) : FAULT_TYPES.length);
  return [...faults].sort((a, b) =>
    Number(a.status === 'done') - Number(b.status === 'done') || severity(a) - severity(b)
    || faultDate(b).localeCompare(faultDate(a)) || b.id - a.id);
}

export function searchMatch(t: { title: string; description?: string; area: string }, q: string) {
  if (!q) return true;
  const s = q.trim().toLowerCase();
  return t.title.toLowerCase().includes(s) || t.area.toLowerCase().includes(s)
    || (t.description || '').toLowerCase().includes(s);
}
