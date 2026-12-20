import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { Currency, CURRENCY_SYMBOL, Task, TYPES } from '../types';
import { costIn, fmtMoney, formatDate, todayIso } from '../logic';
import { api } from '../api';
import { usePersisted } from './Board';
import Modal from './Modal';
import { Icon } from './Icon';
import { DateInput } from './Fields';

type Range = '12m' | 'year' | 'lastyear' | 'all' | 'custom';
type Group = 'month' | 'year';
interface Prefs {
  range: Range; from: string; to: string; area: string; type: string;
  status: 'done' | 'all'; currency: Currency; group: Group;
}
const DEFAULT_PREFS: Prefs = {
  range: '12m', from: '', to: '', area: '', type: '', status: 'done', currency: 'ILS', group: 'month',
};

const MONTHS = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];

/** The date a cost belongs to: when the task was done, or (for open tasks) when it's due / was opened. */
const costDate = (t: Task) => (t.completed_at || t.due_date || t.created_at).slice(0, 10);

function rangeBounds(p: Prefs): [string, string] {
  const today = todayIso();
  const y = Number(today.slice(0, 4));
  switch (p.range) {
    case '12m': {
      const m = Number(today.slice(5, 7));
      const start = m === 12 ? `${y}-01` : `${y - 1}-${String(m + 1).padStart(2, '0')}`;
      return [`${start}-01`, '9999-12-31'];
    }
    case 'year': return [`${y}-01-01`, `${y}-12-31`];
    case 'lastyear': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case 'custom': return [p.from || '0000-01-01', p.to || '9999-12-31'];
    default: return ['0000-01-01', '9999-12-31'];
  }
}

/** Every bucket key (YYYY-MM or YYYY) between two dates, so empty months still show as a gap. */
function bucketKeys(from: string, to: string, group: Group) {
  const keys: string[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4)), em = Number(to.slice(5, 7));
  while (y < ey || (y === ey && (group === 'year' || m <= em))) {
    keys.push(group === 'year' ? String(y) : `${y}-${String(m).padStart(2, '0')}`);
    if (group === 'year') y++;
    else if (++m > 12) { m = 1; y++; }
    if (keys.length > 600) break;
  }
  return keys;
}

const bucketLabel = (k: string, long = false) => {
  if (k.length === 4) return k;
  const m = MONTHS[Number(k.slice(5, 7)) - 1];
  return long ? `${m} ${k.slice(0, 4)}` : `${m} ${k.slice(2, 4)}`;
};

/** Rounds the axis maximum up to a 1/2/2.5/5 step so the gridlines land on readable numbers. */
function niceTicks(max: number, count = 4) {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

const compact = (n: number) => n.toLocaleString('he-IL', { notation: 'compact', maximumFractionDigits: 1 });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

interface Bucket { key: string; total: number; count: number }

/** Bar chart of spending per period. Clicking a bar selects that period (clicking it again clears it). */
function SpendChart({ buckets, currency, selected, onSelect }: {
  buckets: Bucket[]; currency: Currency; selected: string | null; onSelect: (key: string | null) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 240, top = 12, bottom = 26, left = 48, right = 8;
  const plotW = Math.max(0, width - left - right), plotH = H - top - bottom;
  const ticks = niceTicks(Math.max(...buckets.map((b) => b.total), 0));
  const max = ticks[ticks.length - 1] || 1;
  const band = buckets.length ? plotW / buckets.length : 0;
  const barW = Math.max(2, Math.min(32, band * 0.7));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  // Show at most ~10 x labels so they never collide
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 56))));
  const h = hover != null ? buckets[hover] : null;

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="הוצאות לפי תקופה">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis' : 'grid'} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="tick">{compact(t)}</text>
            </g>
          ))}
          {buckets.map((b, i) => {
            const cx = left + band * i + band / 2;
            const bh = (b.total / max) * plotH;
            const r = Math.min(4, barW / 2, bh);
            const x0 = cx - barW / 2, x1 = cx + barW / 2, yb = top + plotH, yt = yb - bh;
            return (
              <g key={b.key}>
                {bh > 0 && (
                  <path className={`bar-mark ${hover === i ? 'hot' : ''} ${selected ? (selected === b.key ? 'sel' : 'dim') : ''}`}
                    d={`M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z`} />
                )}
                {i % every === 0 && <text x={cx} y={H - 8} textAnchor="middle" className="tick">{bucketLabel(b.key)}</text>}
                <rect x={left + band * i} y={top} width={band} height={plotH} fill="transparent"
                  className={b.count ? 'hit' : undefined}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => { setHover(i); if (b.count) onSelect(selected === b.key ? null : b.key); }} />
              </g>
            );
          })}
        </svg>
      )}
      {h && hover != null && (
        <div className="chart-tip" style={{
          left: Math.min(Math.max(left + band * hover + band / 2, 70), width - 70),
          top: Math.max(0, y(h.total) - 8),
        }}>
          <b>{fmtMoney(Math.round(h.total), currency)}</b>
          <span>{bucketLabel(h.key, true)} · {h.count} משימות</span>
          {h.count > 0 && <span className="tip-hint">{selected === h.key ? 'לחיצה מבטלת את הבחירה' : 'לחיצה מציגה את הרשומות'}</span>}
        </div>
      )}
    </div>
  );
}

function RateDialog({ onClose }: { onClose: () => void }) {
  const { state, run } = useStore();
  const [val, setVal] = useState(String(state.settings.eur_rate));
  const [fetching, setFetching] = useState(true);
  const touched = useRef(false);

  // Opening the dialog fetches today's representative rate from the Bank of Israel and saves it
  useEffect(() => {
    let live = true;
    (async () => {
      const r = await run(() => api.refreshEurRate());
      if (!live) return;
      setFetching(false);
      if (r && !touched.current) setVal(String(r.rate));
    })();
    return () => { live = false; };
  }, [run]);

  const save = async () => {
    const n = Number(val);
    if (!(n > 0)) return;
    if (n !== state.settings.eur_rate) await run(() => api.setSetting('eur_rate', n), 'השער עודכן');
    onClose();
  };
  const date = state.settings.eur_rate_date;
  return (
    <Modal title="שער האירו" onClose={onClose}>
      <label className="field">
        <span>כמה ₪ שווה €1</span>
        <input type="number" inputMode="decimal" step="0.0001" autoFocus value={val}
          onChange={(e) => { touched.current = true; setVal(e.target.value); }}
          onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      <p className="muted small">
        {fetching ? 'מעדכן מבנק ישראל…'
          : date ? `השער היציג של בנק ישראל מ-${formatDate(date)} (מתעדכן אוטומטית)` : 'השער הוזן ידנית'}
      </p>
      <p className="muted small">עלויות באירו ננעלות בשקלים לפי השער היציג של בנק ישראל ביום ההזנה. השער כאן משמש להצגת
        עלויות בשקלים באירו, וכגיבוי כשאין חיבור לבנק ישראל.</p>
      <div className="modal-actions">
        <button className="btn primary" onClick={save} disabled={fetching}>{fetching ? 'מעדכן…' : 'אישור'}</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
    </Modal>
  );
}

export default function Reports() {
  const { state, areas, openTask } = useStore();
  const [p, setP] = usePersisted<Prefs>('reports-prefs', DEFAULT_PREFS);
  const [rateOpen, setRateOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const listRef = useRef<HTMLElement>(null);
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setP({ ...p, [k]: v });
  useEffect(() => { if (p.range === 'custom' && !p.from && !p.to) setP({ ...p, from: `${todayIso().slice(0, 4)}-01-01` }); }, [p, setP]);

  const data = useMemo(() => {
    const [from, to] = rangeBounds(p);
    const rows = state.tasks
      .filter((t) => t.cost != null && t.cost !== 0)
      .filter((t) => p.status === 'all' || t.status === 'done')
      .filter((t) => !p.area || t.area === p.area)
      .filter((t) => !p.type || t.type === p.type)
      .map((t) => ({ t, date: costDate(t), amount: costIn(t, p.currency, state.settings) }))
      .filter((r) => r.date >= from && r.date <= to)
      .sort((a, b) => b.amount - a.amount);

    const dates = rows.map((r) => r.date).sort();
    const start = from > '0000-01-01' ? from : dates[0] || todayIso();
    const end = to < '9999-12-31' ? to : (dates[dates.length - 1] > todayIso() ? dates[dates.length - 1] : todayIso());
    const map = new Map(bucketKeys(start, end, p.group).map((k) => [k, { key: k, total: 0, count: 0 }]));
    for (const r of rows) {
      const b = map.get(p.group === 'year' ? r.date.slice(0, 4) : r.date.slice(0, 7));
      if (b) { b.total += r.amount; b.count++; }
    }
    const byArea = new Map<string, number>();
    for (const r of rows) byArea.set(r.t.area, (byArea.get(r.t.area) || 0) + r.amount);
    const areaRows = [...byArea].sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((s, r) => s + r.amount, 0);
    return { rows, buckets: [...map.values()], areaRows, total };
  }, [state, p]);

  // The period picked on the chart; dropped when the filters no longer include it
  const bucketOf = (date: string) => (p.group === 'year' ? date.slice(0, 4) : date.slice(0, 7));
  const sel = picked && data.buckets.some((b) => b.key === picked && b.count) ? picked : null;
  const listed = sel ? data.rows.filter((r) => bucketOf(r.date) === sel) : data.rows.slice(0, 15);
  const pick = (key: string | null) => {
    setPicked(key);
    if (key) requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const mixed = new Set(state.tasks.filter((t) => t.cost).map((t) => t.currency)).size > 1;
  const maxArea = data.areaRows[0]?.[1] || 1;
  const active = p.area || p.type || p.status !== 'done' || p.range !== '12m';

  return (
    <div className="reports">
      <div className="filters">
        <select value={p.range} onChange={(e) => set('range', e.target.value as Range)} aria-label="תקופה" className={p.range !== '12m' ? 'on' : ''}>
          <option value="12m">12 החודשים האחרונים</option>
          <option value="year">השנה</option>
          <option value="lastyear">שנה שעברה</option>
          <option value="all">כל הזמן</option>
          <option value="custom">טווח תאריכים…</option>
        </select>
        {p.range === 'custom' && (
          <>
            <DateInput className="date-filter" value={p.from} max={p.to || undefined} onChange={(v) => set('from', v)} aria-label="מתאריך" />
            <span className="muted">עד</span>
            <DateInput className="date-filter" value={p.to} min={p.from || undefined} onChange={(v) => set('to', v)} aria-label="עד תאריך" />
          </>
        )}
        <select value={p.area} onChange={(e) => set('area', e.target.value)} className={p.area ? 'on' : ''} aria-label="מדור">
          <option value="">כל המדורים</option>
          {areas.map((a) => <option key={a}>{a}</option>)}
        </select>
        <select value={p.type} onChange={(e) => set('type', e.target.value)} className={p.type ? 'on' : ''} aria-label="סוג">
          <option value="">כל הסוגים</option>
          {TYPES.map((t) => <option key={t.name}>{t.name}</option>)}
        </select>
        <select value={p.status} onChange={(e) => set('status', e.target.value as Prefs['status'])} className={p.status !== 'done' ? 'on' : ''} aria-label="סטטוס">
          <option value="done">רק משימות שבוצעו</option>
          <option value="all">כולל משימות פתוחות</option>
        </select>
        <div className="segmented mini" role="radiogroup" aria-label="קיבוץ">
          {(['month', 'year'] as Group[]).map((g) => (
            <button key={g} role="radio" aria-checked={p.group === g} className={p.group === g ? 'active' : ''}
              onClick={() => set('group', g)}>{g === 'month' ? 'חודשי' : 'שנתי'}</button>
          ))}
        </div>
        <div className="segmented mini" role="radiogroup" aria-label="מטבע">
          {(Object.keys(CURRENCY_SYMBOL) as Currency[]).map((c) => (
            <button key={c} role="radio" aria-checked={p.currency === c} className={p.currency === c ? 'active' : ''}
              onClick={() => set('currency', c)}>{CURRENCY_SYMBOL[c]}</button>
          ))}
        </div>
        {active && <button className="btn link" onClick={() => setP({ ...DEFAULT_PREFS, currency: p.currency, group: p.group })}>ניקוי</button>}
      </div>

      <div className="stat-row">
        <div className="stat">
          <span className="muted small">סה״כ הוצאות</span>
          <b>{fmtMoney(Math.round(data.total), p.currency)}</b>
          <span className="muted small">{data.rows.length} משימות עם עלות</span>
        </div>
        {mixed && (
          <button className="stat rate" onClick={() => setRateOpen(true)} title="עדכון שער">
            <span className="muted small">שער המרה</span>
            <b>€1 = ₪{state.settings.eur_rate}</b>
            <span className="muted small">{state.settings.eur_rate_date ? `בנק ישראל, ${formatDate(state.settings.eur_rate_date)}` : 'הוזן ידנית'} · לחצו לעדכון</span>
          </button>
        )}
      </div>

      <section className="panel">
        <h3>הוצאות לפי {p.group === 'month' ? 'חודש' : 'שנה'}</h3>
        {data.rows.length
          ? <SpendChart buckets={data.buckets} currency={p.currency} selected={sel} onSelect={pick} />
          : <p className="empty">אין עלויות בטווח שנבחר</p>}
      </section>

      {data.areaRows.length > 0 && (
        <section className="panel">
          <h3>לפי מדור <span className="muted small">(לחיצה מסננת)</span></h3>
          <div className="hbars">
            {data.areaRows.map(([area, amount]) => (
              <button key={area} className={`hbar ${p.area === area ? 'on' : ''}`} onClick={() => set('area', p.area === area ? '' : area)}>
                <span className="hbar-label">{area}</span>
                <span className="hbar-track"><i style={{ width: `${Math.max(1, (amount / maxArea) * 100)}%` }} /></span>
                <span className="hbar-val">{fmtMoney(Math.round(amount), p.currency)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {data.rows.length > 0 && (
        <section className={`panel ${sel ? 'picked' : ''}`} ref={listRef}>
          {sel ? (
            <div className="panel-head">
              <h3>הוצאות ב{p.group === 'year' ? 'שנת ' : ''}{bucketLabel(sel, true)}
                <span className="muted small"> · {listed.length} רשומות · {fmtMoney(Math.round(listed.reduce((a, r) => a + r.amount, 0)), p.currency)}</span>
              </h3>
              <button className="btn small" onClick={() => pick(null)}><Icon name="close" size={14} /> הצג הכול</button>
            </div>
          ) : (
            <h3>ההוצאות הגדולות <span className="muted small">(לחיצה על עמודה בגרף מציגה את הרשומות שלה)</span></h3>
          )}
          <div className="cost-table">
            {listed.map(({ t, date, amount }) => (
              <button key={t.id} className="cost-row" onClick={() => openTask(t.id)}>
                <span className="title">{t.title}</span>
                <span className="muted small">{t.area}</span>
                <span className="muted small">{formatDate(date)}</span>
                <span className="amount">
                  {fmtMoney(Math.round(amount), p.currency)}
                  {t.currency !== p.currency && <span className="muted small"> ({fmtMoney(t.cost!, t.currency)})</span>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {rateOpen && <RateDialog onClose={() => setRateOpen(false)} />}
    </div>
  );
}
