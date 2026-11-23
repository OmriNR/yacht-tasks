// One-time migration: copy everything from the old SQLite file into PostgreSQL.
//   npm run migrate:sqlite [-- path/to/yacht.db]
// Replaces whatever is currently in the PostgreSQL tables. Ids are kept, so links between tasks survive.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { pool, initSchema, tx, ph, DATA_DIR } from '../server/db.mjs';

const file = process.argv[2] || path.join(DATA_DIR, 'yacht.db');
if (!fs.existsSync(file)) {
  console.error(`SQLite file not found: ${file}`);
  process.exit(1);
}
const lite = new DatabaseSync(file, { readOnly: true });
const rows = (table, order = 'id') => lite.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();

await initSchema();
await tx(async (c) => {
  await c.query('TRUNCATE tasks, inventory, meter_log RESTART IDENTITY');
  const copy = async (table, list) => {
    for (const r of list) {
      const keys = Object.keys(r);
      await c.query(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${ph(keys.length)})`, Object.values(r));
    }
    console.log(`${table}: ${list.length} rows`);
  };
  // Parents have lower ids than their sub-tasks, so id order satisfies the foreign key
  // The SQLite version had no currency column; its costs were in euros
  await copy('tasks', rows('tasks').map((r) => ({ currency: 'EUR', ...r })));
  await copy('inventory', rows('inventory'));
  await copy('meter_log', rows('meter_log'));
  for (const m of rows('meters', 'key')) {
    await c.query('UPDATE meters SET value = $1, updated_at = $2 WHERE key = $3', [m.value, m.updated_at, m.key]);
  }
  for (const t of ['tasks', 'inventory', 'meter_log']) {
    await c.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 0) + 1, false)`);
  }
});
await pool.end();
console.log('Done.');
