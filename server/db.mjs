import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve(import.meta.dirname, '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'yacht.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS tasks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id    INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  series_id    TEXT,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  area         TEXT NOT NULL DEFAULT 'כללי',
  type         TEXT NOT NULL DEFAULT 'שפצור',
  priority     INTEGER NOT NULL DEFAULT 3,
  status       TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','done')),
  due_date     TEXT,
  due_hours    REAL,
  due_nm       REAL,
  rec_every    INTEGER,
  rec_unit     TEXT CHECK (rec_unit IN ('days','weeks','months','years') OR rec_unit IS NULL),
  rec_hours    REAL,
  rec_nm       REAL,
  rec_event    TEXT CHECK (rec_event IN ('haulout','presail','asneeded') OR rec_event IS NULL),
  cost         REAL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  completed_at TEXT,
  done_hours   REAL,
  done_nm      REAL
);
CREATE INDEX IF NOT EXISTS tasks_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS tasks_series ON tasks(series_id);

CREATE TABLE IF NOT EXISTS inventory (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL,
  area     TEXT NOT NULL DEFAULT 'כללי',
  part_no  TEXT NOT NULL DEFAULT '',
  qty      REAL NOT NULL DEFAULT 0,
  min_qty  REAL,
  unit     TEXT NOT NULL DEFAULT '',
  price    REAL,
  notes    TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS meters (
  key        TEXT PRIMARY KEY CHECK (key IN ('engine_hours','nm')),
  value      REAL,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS meter_log (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  key   TEXT NOT NULL,
  value REAL NOT NULL,
  at    TEXT NOT NULL
);
INSERT OR IGNORE INTO meters (key, value) VALUES ('engine_hours', NULL), ('nm', NULL);
`);

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function seedIfEmpty({ force = false } = {}) {
  const seedFile = path.join(DATA_DIR, 'seed.json');
  const count = db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n;
  if ((count > 0 && !force) || !fs.existsSync(seedFile)) return false;
  const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
  const now = new Date().toISOString();
  tx(() => {
    if (force) db.exec('DELETE FROM tasks; DELETE FROM inventory;');
    const cols = ['title', 'description', 'area', 'type', 'priority', 'status', 'series_id', 'due_date',
      'rec_every', 'rec_unit', 'rec_hours', 'rec_nm', 'rec_event', 'cost', 'completed_at'];
    const ins = db.prepare(`INSERT INTO tasks (${cols.join(',')}, created_at, updated_at)
      VALUES (${cols.map(() => '?').join(',')}, ?, ?)`);
    for (const t of seed.tasks) {
      const created = t.completed_at ? `${t.completed_at}T12:00:00.000Z` : now;
      ins.run(...cols.map((c) => t[c] ?? null), created, now);
    }
    const insInv = db.prepare(`INSERT INTO inventory (name, area, part_no, qty, unit, price, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const i of seed.inventory || []) {
      insInv.run(i.name, i.area, i.part_no ?? '', i.qty ?? 0, i.unit ?? '', i.price ?? null, i.notes ?? '');
    }
  });
  return true;
}
