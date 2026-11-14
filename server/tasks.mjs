import { db, tx } from './db.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const EDITABLE = ['title', 'description', 'area', 'type', 'priority', 'status', 'due_date', 'due_hours', 'due_nm',
  'rec_every', 'rec_unit', 'rec_hours', 'rec_nm', 'rec_event', 'cost', 'completed_at', 'parent_id'];

const nowIso = () => new Date().toISOString();
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const getTask = (id) => db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
const children = (id) => db.prepare('SELECT * FROM tasks WHERE parent_id = ? ORDER BY id').all(id);
const meter = (key) => db.prepare('SELECT value FROM meters WHERE key = ?').get(key)?.value ?? null;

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
    if (['priority', 'rec_every', 'parent_id'].includes(k) && v != null) v = parseInt(v, 10);
    if (['due_hours', 'due_nm', 'rec_hours', 'rec_nm', 'cost'].includes(k) && v != null) v = Number(v);
    if (typeof v === 'number' && Number.isNaN(v)) v = null;
    out[k] = v;
  }
  if ('title' in out && !String(out.title || '').trim()) throw new HttpError(400, 'חסרה כותרת למשימה');
  if ('status' in out && !['new', 'in_progress', 'done'].includes(out.status)) throw new HttpError(400, 'סטטוס לא חוקי');
  if ('description' in out && out.description == null) out.description = '';
  return out;
}

function writeRow(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
    .run(...keys.map((k) => fields[k]), nowIso(), id);
}

/** Create the next occurrence of a recurring task that was just completed. */
function spawnNext(task) {
  const seriesId = task.series_id || `s${task.id}`;
  if (!task.series_id) writeRow(task.id, { series_id: seriesId });
  const open = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE series_id = ? AND status != 'done' AND id != ?")
    .get(seriesId, task.id).n;
  if (open > 0) return null;

  const doneDate = (task.completed_at || today()).slice(0, 10);
  const next = {
    due_date: task.rec_every && task.rec_unit ? addInterval(doneDate, task.rec_every, task.rec_unit) : null,
    due_hours: task.rec_hours && task.done_hours != null ? task.done_hours + task.rec_hours : null,
    due_nm: task.rec_nm && task.done_nm != null ? task.done_nm + task.rec_nm : null,
  };
  const now = nowIso();
  const r = db.prepare(`INSERT INTO tasks (parent_id, series_id, title, description, area, type, priority, status,
      due_date, due_hours, due_nm, rec_every, rec_unit, rec_hours, rec_nm, rec_event, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(task.parent_id, seriesId, task.title, task.description, task.area, task.type, task.priority,
      next.due_date, next.due_hours, next.due_nm, task.rec_every, task.rec_unit, task.rec_hours, task.rec_nm,
      task.rec_event, now, now);
  const newId = Number(r.lastInsertRowid);
  // Copy the checklist (sub-tasks) so every occurrence starts fresh
  const insSub = db.prepare(`INSERT INTO tasks (parent_id, title, description, area, type, priority, status,
      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)`);
  for (const c of children(task.id)) insSub.run(newId, c.title, c.description, c.area, c.type, c.priority, now, now);
  return newId;
}

/** Apply a status change with all its side effects (completion stamps, recurrence, parent roll-up). */
function setStatus(id, status) {
  const task = getTask(id);
  if (task.status === status) return;
  const subs = children(id);
  if (status === 'done' && subs.some((s) => s.status !== 'done')) {
    throw new HttpError(409, 'אי אפשר לסגור משימה עם תתי-משימות פתוחות');
  }
  const fields = { status };
  if (status === 'done') {
    fields.completed_at = today();
    fields.done_hours = meter('engine_hours');
    fields.done_nm = meter('nm');
  } else if (task.status === 'done') {
    fields.completed_at = null;
    fields.done_hours = null;
    fields.done_nm = null;
  }
  writeRow(id, fields);
  const updated = getTask(id);
  if (status === 'done' && isRecurring(updated)) spawnNext(updated);
  if (updated.parent_id) rollUp(updated.parent_id);
}

/** A parent is done exactly when all its sub-tasks are done; partial progress means in progress. */
function rollUp(parentId) {
  const parent = getTask(parentId);
  if (!parent) return;
  const subs = children(parentId);
  if (!subs.length) return;
  const allDone = subs.every((s) => s.status === 'done');
  const anyStarted = subs.some((s) => s.status !== 'new');
  if (allDone) setStatus(parentId, 'done');
  else if (parent.status === 'done' || (parent.status === 'new' && anyStarted)) setStatus(parentId, 'in_progress');
}

export function createTask(body) {
  const fields = sanitize(body);
  if (!fields.title) throw new HttpError(400, 'חסרה כותרת למשימה');
  const status = fields.status || 'new';
  delete fields.status;
  return tx(() => {
    if (fields.parent_id) {
      const parent = getTask(fields.parent_id);
      if (!parent) throw new HttpError(400, 'משימת אב לא קיימת');
      if (parent.parent_id) throw new HttpError(400, 'אפשר רמה אחת של תתי-משימות בלבד');
      fields.area ??= parent.area;
      fields.type ??= parent.type;
      fields.priority ??= parent.priority;
    }
    const now = nowIso();
    const keys = Object.keys(fields);
    const r = db.prepare(`INSERT INTO tasks (${[...keys, 'status', 'created_at', 'updated_at'].join(',')})
      VALUES (${[...keys, 'status', 'created_at', 'updated_at'].map(() => '?').join(',')})`)
      .run(...keys.map((k) => fields[k]), 'new', now, now);
    const id = Number(r.lastInsertRowid);
    if (status !== 'new') setStatus(id, status);
    else if (fields.parent_id) rollUp(fields.parent_id);
    return getTask(id);
  });
}

export function updateTask(id, body) {
  return tx(() => {
    const task = getTask(id);
    if (!task) throw new HttpError(404, 'משימה לא נמצאה');
    const fields = sanitize(body);
    const status = fields.status;
    delete fields.status;
    delete fields.parent_id; // moving between parents is not supported
    writeRow(id, fields);
    if (status && status !== task.status) setStatus(id, status);
    // Keep sub-tasks' area in sync with the parent
    if (fields.area) db.prepare('UPDATE tasks SET area = ? WHERE parent_id = ?').run(fields.area, id);
    return getTask(id);
  });
}

export function deleteTask(id) {
  return tx(() => {
    const task = getTask(id);
    if (!task) throw new HttpError(404, 'משימה לא נמצאה');
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    if (task.parent_id) rollUp(task.parent_id);
  });
}

export function setMeter(key, value) {
  if (!['engine_hours', 'nm'].includes(key)) throw new HttpError(400, 'מונה לא מוכר');
  const v = Number(value);
  if (!Number.isFinite(v) || v < 0) throw new HttpError(400, 'ערך לא חוקי');
  const now = nowIso();
  tx(() => {
    db.prepare('UPDATE meters SET value = ?, updated_at = ? WHERE key = ?').run(v, now, key);
    db.prepare('INSERT INTO meter_log (key, value, at) VALUES (?, ?, ?)').run(key, v, now);
  });
}
