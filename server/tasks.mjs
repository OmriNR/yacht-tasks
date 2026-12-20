import { tx, all, one, ph, pool } from './db.mjs';
import { eurRateOn, preloadRates } from './fx.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const EDITABLE = ['title', 'description', 'area', 'type', 'priority', 'status', 'due_date', 'due_hours', 'due_nm',
  'rec_every', 'rec_unit', 'rec_hours', 'rec_nm', 'rec_event', 'cost', 'currency', 'completed_at', 'parent_id', 'sail_id',
  'fault_date', 'solution'];

const nowIso = () => new Date().toISOString();
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const getTask = (c, id) => one(c, 'SELECT * FROM tasks WHERE id = $1', [id]);
const children = (c, id) => all(c, 'SELECT * FROM tasks WHERE parent_id = $1 ORDER BY id', [id]);
const meter = async (c, key) => (await one(c, 'SELECT value FROM meters WHERE key = $1', [key]))?.value ?? null;

export const isRecurring = (t) => !!((t.rec_every && t.rec_unit) || t.rec_hours || t.rec_nm || t.rec_event);

function addInterval(iso, n, unit) {
  const d = new Date(`${iso}T12:00:00`);
  if (unit === 'days') d.setDate(d.getDate() + n);
  else if (unit === 'weeks') d.setDate(d.getDate() + 7 * n);
  else {
    const months = unit === 'years' ? 12 * n : n;
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function sanitize(patch) {
  const out = {};
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    let v = patch[k];
    if (v === '') v = null;
    if (['priority', 'rec_every', 'parent_id', 'sail_id'].includes(k) && v != null) v = parseInt(v, 10);
    if (['due_hours', 'due_nm', 'rec_hours', 'rec_nm', 'cost'].includes(k) && v != null) v = Number(v);
    if (typeof v === 'number' && Number.isNaN(v)) v = null;
    out[k] = v;
  }
  if ('title' in out && !String(out.title || '').trim()) throw new HttpError(400, 'חסרה כותרת למשימה');
  if ('status' in out && !['new', 'in_progress', 'done'].includes(out.status)) throw new HttpError(400, 'סטטוס לא חוקי');
  if ('description' in out && out.description == null) out.description = '';
  if ('solution' in out) out.solution = out.solution == null ? '' : String(out.solution);
  for (const k of ['due_date', 'completed_at', 'fault_date']) {
    if (out[k] != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(out[k]).slice(0, 10))) throw new HttpError(400, 'תאריך לא חוקי');
  }
  if ('currency' in out && !['ILS', 'EUR'].includes(out.currency)) throw new HttpError(400, 'מטבע לא חוקי');
  return out;
}

async function writeRow(c, id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const n = keys.length;
  await c.query(`UPDATE tasks SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = $${n + 1}
    WHERE id = $${n + 2}`, [...keys.map((k) => fields[k]), nowIso(), id]);
}

/** Create the next occurrence of a recurring task that was just completed. */
async function spawnNext(c, task) {
  const seriesId = task.series_id || `s${task.id}`;
  if (!task.series_id) await writeRow(c, task.id, { series_id: seriesId });
  const { n: open } = await one(c,
    "SELECT COUNT(*)::int AS n FROM tasks WHERE series_id = $1 AND status != 'done' AND id != $2", [seriesId, task.id]);
  if (open > 0) return null;

  const doneDate = (task.completed_at || today()).slice(0, 10);
  const next = {
    due_date: task.rec_every && task.rec_unit ? addInterval(doneDate, task.rec_every, task.rec_unit) : null,
    due_hours: task.rec_hours && task.done_hours != null ? task.done_hours + task.rec_hours : null,
    due_nm: task.rec_nm && task.done_nm != null ? task.done_nm + task.rec_nm : null,
  };
  const now = nowIso();
  const { id: newId } = await one(c, `INSERT INTO tasks (parent_id, series_id, title, description, area, type,
      priority, status, due_date, due_hours, due_nm, rec_every, rec_unit, rec_hours, rec_nm, rec_event,
      created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'new', $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
  [task.parent_id, seriesId, task.title, task.description, task.area, task.type, task.priority,
    next.due_date, next.due_hours, next.due_nm, task.rec_every, task.rec_unit, task.rec_hours, task.rec_nm,
    task.rec_event, now, now]);
  // Copy the checklist (sub-tasks) so every occurrence starts fresh
  for (const s of await children(c, task.id)) {
    await c.query(`INSERT INTO tasks (parent_id, title, description, area, type, priority, status,
      created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, 'new', $7, $8)`,
    [newId, s.title, s.description, s.area, s.type, s.priority, now, now]);
  }
  return newId;
}

/**
 * Give open usage-based recurring tasks a next due point when one is missing: e.g. engine hours were added
 * to an existing task, or the task was created before the meter had a reading. Counts from the last
 * completion in the series when known, otherwise from the current meter reading.
 * (Date-based tasks without a date are left alone: they show as "not done yet".)
 */
export async function fillMissingDue(c, onlyId = null) {
  const hours = await meter(c, 'engine_hours');
  const nm = await meter(c, 'nm');
  const tasks = await all(c, `SELECT * FROM tasks WHERE parent_id IS NULL AND status != 'done' AND rec_event IS NULL
    AND ((rec_hours IS NOT NULL AND due_hours IS NULL) OR (rec_nm IS NOT NULL AND due_nm IS NULL))
    ${onlyId ? 'AND id = $1' : ''}`, onlyId ? [onlyId] : []);
  for (const t of tasks) {
    const last = t.series_id ? await one(c, `SELECT done_hours, done_nm FROM tasks
      WHERE series_id = $1 AND status = 'done' ORDER BY completed_at DESC NULLS LAST, id DESC LIMIT 1`, [t.series_id]) : null;
    const fields = {};
    if (t.rec_hours && t.due_hours == null) {
      const base = last?.done_hours ?? hours;
      if (base != null) fields.due_hours = base + t.rec_hours;
    }
    if (t.rec_nm && t.due_nm == null) {
      const base = last?.done_nm ?? nm;
      if (base != null) fields.due_nm = base + t.rec_nm;
    }
    if (Object.keys(fields).length) await writeRow(c, t.id, fields);
  }
}

/** Apply a status change with all its side effects (completion stamps, recurrence, parent roll-up). */
async function setStatus(c, id, status) {
  const task = await getTask(c, id);
  if (task.status === status) return;
  const subs = await children(c, id);
  if (status === 'done' && subs.some((s) => s.status !== 'done')) {
    throw new HttpError(409, 'אי אפשר לסגור משימה עם תתי-משימות פתוחות');
  }
  const fields = { status };
  if (status === 'done') {
    fields.completed_at = today();
    fields.done_hours = await meter(c, 'engine_hours');
    fields.done_nm = await meter(c, 'nm');
  } else if (task.status === 'done') {
    fields.completed_at = null;
    fields.done_hours = null;
    fields.done_nm = null;
  }
  await writeRow(c, id, fields);
  const updated = await getTask(c, id);
  if (status === 'done' && isRecurring(updated)) await spawnNext(c, updated);
  if (updated.parent_id) await rollUp(c, updated.parent_id);
}

/** A parent is done exactly when all its sub-tasks are done; partial progress means in progress. */
async function rollUp(c, parentId) {
  const parent = await getTask(c, parentId);
  if (!parent) return;
  const subs = await children(c, parentId);
  if (!subs.length) return;
  const allDone = subs.every((s) => s.status === 'done');
  const anyStarted = subs.some((s) => s.status !== 'new');
  if (allDone) await setStatus(c, parentId, 'done');
  else if (parent.status === 'done' || (parent.status === 'new' && anyStarted)) await setStatus(c, parentId, 'in_progress');
}

/**
 * The shekel value of a cost, fixed at the given day's rate. Shekel costs are their own value.
 * If the Bank of Israel can't be reached, the rate set in the app is used and marked 'manual'.
 */
async function lockCost(cost, currency, date = today()) {
  if (cost == null) return { cost_ils: null, fx_rate: null, fx_date: null, fx_source: null };
  if (currency !== 'EUR') return { cost_ils: cost, fx_rate: null, fx_date: null, fx_source: null };
  try {
    const r = await eurRateOn(date);
    return { cost_ils: Math.round(cost * r.rate * 100) / 100, fx_rate: r.rate, fx_date: r.date, fx_source: 'boi' };
  } catch (e) {
    console.warn('Exchange rate:', e.message);
    const rate = Number((await one(pool, "SELECT value FROM settings WHERE key = 'eur_rate'"))?.value) || 3.8;
    return { cost_ils: Math.round(cost * rate * 100) / 100, fx_rate: rate, fx_date: date, fx_source: 'manual' };
  }
}

/** Lock costs that were entered before costs were locked: euros at the rate of the day they were done/opened. */
export async function lockOldCosts() {
  await pool.query("UPDATE tasks SET cost_ils = cost WHERE cost IS NOT NULL AND cost_ils IS NULL AND currency = 'ILS'");
  const rows = await all(pool, `SELECT id, cost, COALESCE(completed_at, created_at::date)::text AS day FROM tasks
    WHERE cost IS NOT NULL AND cost_ils IS NULL AND currency = 'EUR' ORDER BY day`);
  if (!rows.length) return;
  try {
    await preloadRates(rows[0].day, rows[rows.length - 1].day);
  } catch (e) {
    console.warn(`Couldn't lock ${rows.length} old euro costs yet (will retry on next start):`, e.message);
    return;
  }
  for (const r of rows) {
    try {
      const { rate, date } = await eurRateOn(r.day);
      await pool.query(`UPDATE tasks SET cost_ils = $1, fx_rate = $2, fx_date = $3, fx_source = 'boi'
        WHERE id = $4 AND cost_ils IS NULL`, [Math.round(r.cost * rate * 100) / 100, rate, date, r.id]);
    } catch (e) {
      console.warn(`Task ${r.id}: ${e.message}`);
    }
  }
  console.log(`Locked ${rows.length} old euro costs at Bank of Israel rates`);
}

export async function createTask(body) {
  const fields = sanitize(body);
  if (!fields.title) throw new HttpError(400, 'חסרה כותרת למשימה');
  if ('cost' in fields) Object.assign(fields, await lockCost(fields.cost, fields.currency ?? 'ILS'));
  const status = fields.status || 'new';
  delete fields.status;
  return tx(async (c) => {
    if (fields.parent_id) {
      const parent = await getTask(c, fields.parent_id);
      if (!parent) throw new HttpError(400, 'משימת אב לא קיימת');
      if (parent.parent_id) throw new HttpError(400, 'אפשר רמה אחת של תתי-משימות בלבד');
      fields.area ??= parent.area;
      fields.type ??= parent.type;
      fields.priority ??= parent.priority;
    }
    const now = nowIso();
    const keys = [...Object.keys(fields), 'status', 'created_at', 'updated_at'];
    const { id } = await one(c, `INSERT INTO tasks (${keys.join(',')}) VALUES (${ph(keys.length)}) RETURNING id`,
      [...Object.values(fields), 'new', now, now]);
    if (status !== 'new') await setStatus(c, id, status);
    else if (fields.parent_id) await rollUp(c, fields.parent_id);
    await fillMissingDue(c, id);
    return getTask(c, id);
  });
}

export async function updateTask(id, body) {
  let lock = null;
  if ('cost' in body || 'currency' in body) {
    // Fetch the rate before the transaction, so a slow bank doesn't hold the write lock
    const cur = await getTask(pool, id);
    const f = sanitize(body);
    const cost = 'cost' in f ? f.cost : cur?.cost;
    const currency = 'currency' in f ? f.currency : cur?.currency;
    if (cur && (cost !== cur.cost || currency !== cur.currency || (cost != null && cur.cost_ils == null))) {
      lock = await lockCost(cost, currency);
    }
  }
  return tx(async (c) => {
    const task = await getTask(c, id);
    if (!task) throw new HttpError(404, 'משימה לא נמצאה');
    const fields = sanitize(body);
    if (lock) Object.assign(fields, lock);
    const status = fields.status;
    delete fields.status;
    delete fields.parent_id; // moving between parents is not supported
    await writeRow(c, id, fields);
    if (status && status !== task.status) await setStatus(c, id, status);
    // Keep sub-tasks' area in sync with the parent
    if (fields.area) await c.query('UPDATE tasks SET area = $1 WHERE parent_id = $2', [fields.area, id]);
    // Covers the edited task and, after a completion, the next occurrence it spawned
    await fillMissingDue(c);
    return getTask(c, id);
  });
}

export function deleteTask(id) {
  return tx(async (c) => {
    const task = await getTask(c, id);
    if (!task) throw new HttpError(404, 'משימה לא נמצאה');
    await c.query('DELETE FROM tasks WHERE id = $1', [id]);
    if (task.parent_id) await rollUp(c, task.parent_id);
  });
}

/** Write a meter reading inside an open transaction (also fills in due points that were waiting for it). */
export async function writeMeter(c, key, v) {
  const now = nowIso();
  await c.query('UPDATE meters SET value = $1, updated_at = $2 WHERE key = $3', [v, now, key]);
  await c.query('INSERT INTO meter_log (key, value, at) VALUES ($1, $2, $3)', [key, v, now]);
  await fillMissingDue(c);
}
export { meter as readMeter };

export async function setMeter(key, value) {
  if (!['engine_hours', 'nm'].includes(key)) throw new HttpError(400, 'מונה לא מוכר');
  const v = Number(value);
  if (!Number.isFinite(v) || v < 0) throw new HttpError(400, 'ערך לא חוקי');
  await tx((c) => writeMeter(c, key, v));
}

export async function setSetting(key, value) {
  if (key !== 'eur_rate') throw new HttpError(400, 'הגדרה לא מוכרת');
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) throw new HttpError(400, 'ערך לא חוקי');
  await tx(async (c) => {
    await c.query('UPDATE settings SET value = $1 WHERE key = $2', [String(v), key]);
    // Typed in by hand: no longer the bank's rate of a given day
    await c.query("UPDATE settings SET value = '' WHERE key = 'eur_rate_date'");
  });
}

/** Set the app's euro rate to the latest Bank of Israel representative rate. */
export async function refreshEurRate() {
  let r;
  try {
    r = await eurRateOn(today());
  } catch (e) {
    console.warn('Exchange rate:', e.message);
    throw new HttpError(502, 'אין חיבור לבנק ישראל כרגע. אפשר להזין את השער ידנית.');
  }
  await tx(async (c) => {
    await c.query("UPDATE settings SET value = $1 WHERE key = 'eur_rate'", [String(r.rate)]);
    await c.query("UPDATE settings SET value = $1 WHERE key = 'eur_rate_date'", [r.date]);
  });
  return r;
}
