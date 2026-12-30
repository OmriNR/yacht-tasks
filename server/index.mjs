import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pool, initSchema, seedIfEmpty, tx, all, one, ph, DATABASE_URL } from './db.mjs';
import {
  HttpError, createTask, updateTask, deleteTask, setMeter, setSetting, refreshEurRate, fillMissingDue, lockOldCosts,
} from './tasks.mjs';
import {
  createSail, updateSail, deleteSail, createCrew, updateCrew, deleteCrew, addPhoto, updatePhoto, deletePhoto, photoBytes,
  updateVoyage, deleteVoyage, sailState, addLog, updateLog, deleteLog,
} from './sails.mjs';
import { AUTH_ENABLED, isAuthed, login, logoutHeaders } from './auth.mjs';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DIST = path.resolve(import.meta.dirname, '../web/dist');

if (!AUTH_ENABLED) {
  if (process.env.RENDER || process.env.NODE_ENV === 'production') {
    console.error('APP_PASSWORD is not set. Refusing to start a public server without a password.');
    process.exit(1);
  }
  console.warn('APP_PASSWORD is not set: the app is open to anyone who can reach it.');
}

try {
  await initSchema();
} catch (e) {
  const where = new URL(DATABASE_URL);
  console.error(`Cannot connect to PostgreSQL at ${where.host}${where.pathname}: ${e.message || e.code}`);
  console.error('Start it with "npm run db:up", or set DATABASE_URL.');
  process.exit(1);
}
if (process.argv.includes('--reseed')) {
  console.log(await seedIfEmpty({ force: true }) ? 'Database re-seeded from data/seed.json' : 'data/seed.json not found');
  await pool.end();
  process.exit(0);
}
if (await seedIfEmpty()) console.log('Seeded database from data/seed.json');
// Fix up tasks that were left without a next due point by older versions
await tx((c) => fillMissingDue(c));
// Needs the Bank of Israel, so it runs in the background instead of delaying startup
lockOldCosts().catch((e) => console.warn('Locking old costs failed:', e.message));
// Keep the app's euro rate at the latest Bank of Israel rate (a rate typed in by hand stays until the bank answers)
const autoRate = () => refreshEurRate().catch(() => {});
autoRate();
setInterval(autoRate, 6 * 3600e3).unref();

const INV_FIELDS = ['name', 'area', 'part_no', 'qty', 'min_qty', 'unit', 'price', 'notes'];

/** Up to three shop links. Only http(s) addresses, so a link can never run script when clicked. */
function shopLinks(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'רשימת קישורים לא חוקית');
  const out = [];
  for (const raw of list) {
    let v = String(raw ?? '').trim();
    if (!v) continue;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
    let u;
    try {
      u = new URL(v);
    } catch {
      throw new HttpError(400, `קישור לא חוקי: ${v}`);
    }
    if (!['http:', 'https:'].includes(u.protocol) || v.length > 2000) throw new HttpError(400, `קישור לא חוקי: ${v}`);
    out.push(u.href);
  }
  if (out.length > 3) throw new HttpError(400, 'אפשר עד 3 קישורים');
  return JSON.stringify(out);
}

function inventoryFields(body) {
  const out = {};
  for (const k of INV_FIELDS) {
    if (!(k in body)) continue;
    let v = body[k];
    if (['qty', 'min_qty', 'price'].includes(k)) v = v === '' || v == null ? null : Number(v);
    else v = v == null ? '' : String(v);
    if (typeof v === 'number' && Number.isNaN(v)) v = null;
    out[k] = v;
  }
  if ('links' in body) out.links = shopLinks(body.links);
  if ('qty' in out && out.qty == null) out.qty = 0;
  if ('name' in out && !out.name.trim()) throw new HttpError(400, 'חסר שם פריט');
  return out;
}

async function state() {
  const [tasks, inventory, meters, settings, diary] = await Promise.all([
    all(pool, 'SELECT * FROM tasks ORDER BY id'),
    all(pool, 'SELECT * FROM inventory ORDER BY area, name'),
    all(pool, 'SELECT key, value, updated_at FROM meters'),
    all(pool, 'SELECT key, value FROM settings'),
    sailState(pool),
  ]);
  const setting = (k) => settings.find((s) => s.key === k)?.value;
  return {
    tasks,
    inventory,
    meters: Object.fromEntries(meters.map((m) => [m.key, { value: m.value, updated_at: m.updated_at }])),
    settings: { eur_rate: Number(setting('eur_rate')) || 3.8, eur_rate_date: setting('eur_rate_date') || null },
    ...diary,
  };
}

const routes = [
  ['GET', /^\/api\/state$/, () => state()],
  ['POST', /^\/api\/tasks$/, (_, body) => createTask(body)],
  ['PATCH', /^\/api\/tasks\/(\d+)$/, ([id], body) => updateTask(Number(id), body)],
  ['DELETE', /^\/api\/tasks\/(\d+)$/, ([id]) => deleteTask(Number(id))],
  ['PUT', /^\/api\/meters\/(\w+)$/, ([key], body) => setMeter(key, body.value)],
  ['PUT', /^\/api\/settings\/(\w+)$/, ([key], body) => setSetting(key, body.value)],
  ['POST', /^\/api\/settings\/eur_rate\/refresh$/, () => refreshEurRate()],
  ['PATCH', /^\/api\/voyages\/(\d+)$/, ([id], body) => updateVoyage(pool, Number(id), body)],
  ['DELETE', /^\/api\/voyages\/(\d+)$/, ([id]) => deleteVoyage(Number(id))],
  ['POST', /^\/api\/sails$/, (_, body) => createSail(body)],
  ['PATCH', /^\/api\/sails\/(\d+)$/, ([id], body) => updateSail(Number(id), body)],
  ['DELETE', /^\/api\/sails\/(\d+)$/, ([id]) => deleteSail(Number(id))],
  ['POST', /^\/api\/sails\/(\d+)\/photos$/, ([id], body) => addPhoto(Number(id), body)],
  ['POST', /^\/api\/sails\/(\d+)\/log$/, ([id], body) => addLog(pool, Number(id), body)],
  ['PATCH', /^\/api\/log\/(\d+)$/, ([id], body) => updateLog(pool, Number(id), body)],
  ['DELETE', /^\/api\/log\/(\d+)$/, ([id]) => deleteLog(pool, Number(id))],
  ['PATCH', /^\/api\/photos\/(\d+)$/, ([id], body) => updatePhoto(pool, Number(id), body)],
  ['DELETE', /^\/api\/photos\/(\d+)$/, ([id]) => deletePhoto(Number(id))],
  ['POST', /^\/api\/crew$/, (_, body) => createCrew(pool, body)],
  ['PATCH', /^\/api\/crew\/(\d+)$/, ([id], body) => updateCrew(pool, Number(id), body)],
  ['DELETE', /^\/api\/crew\/(\d+)$/, ([id]) => deleteCrew(pool, Number(id))],
  ['POST', /^\/api\/inventory$/, (_, body) => {
    const f = inventoryFields(body);
    if (!f.name) throw new HttpError(400, 'חסר שם פריט');
    const keys = Object.keys(f);
    return one(pool, `INSERT INTO inventory (${keys.join(',')}) VALUES (${ph(keys.length)}) RETURNING *`,
      Object.values(f));
  }],
  ['PATCH', /^\/api\/inventory\/(\d+)$/, async ([id], body) => {
    const f = inventoryFields(body);
    const keys = Object.keys(f);
    const row = keys.length
      ? await one(pool, `UPDATE inventory SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}
          WHERE id = $${keys.length + 1} RETURNING *`, [...Object.values(f), Number(id)])
      : await one(pool, 'SELECT * FROM inventory WHERE id = $1', [Number(id)]);
    if (!row) throw new HttpError(404, 'פריט לא נמצא');
    return row;
  }],
  ['DELETE', /^\/api\/inventory\/(\d+)$/, async ([id]) => {
    await pool.query('DELETE FROM inventory WHERE id = $1', [Number(id)]);
  }],
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

function serveStatic(pathname, res) {
  if (!fs.existsSync(DIST)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Frontend not built. Run "npm run build", or use "npm run dev" for development.');
  }
  let urlPath;
  try {
    urlPath = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'Bad request');
  }
  let file = path.join(DIST, urlPath);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(DIST, 'index.html');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > limit) reject(new HttpError(413, 'Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const json = (status, data, headers = {}) => {
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
    res.end(JSON.stringify(data));
  };
  // Everything, including parsing the address, stays inside the try: an error thrown from this
  // async handler would otherwise be an unhandled rejection, which stops the whole server.
  try {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://x').pathname;
    } catch {
      throw new HttpError(400, 'Bad request');
    }
    // Health check for the host; deliberately doesn't touch the database so it can sleep
    if (pathname === '/healthz') return json(200, { ok: true });
    if (!pathname.startsWith('/api/')) return serveStatic(pathname, res);
    if (pathname === '/api/login' && req.method === 'POST') {
      return json(...login(req, (await readBody(req)).password));
    }
    if (pathname === '/api/logout' && req.method === 'POST') return json(200, { ok: true }, logoutHeaders(req));
    if (!isAuthed(req)) throw new HttpError(401, 'נדרשת התחברות');
    const photo = req.method === 'GET' && pathname.match(/^\/api\/photos\/(\d+)(\/thumb)?$/);
    if (photo) {
      const data = await photoBytes(pool, Number(photo[1]), !!photo[2]);
      // A photo id never gets different bytes, so the browser can keep it forever
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
      return res.end(data);
    }
    const route = routes.find(([m, re]) => m === req.method && re.test(pathname));
    if (!route) throw new HttpError(404, 'Not found');
    const params = pathname.match(route[1]).slice(1);
    // Photo uploads carry the image as base64, so they get a bigger allowance
    const limit = /\/photos$/.test(pathname) ? 12e6 : 1e6;
    const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req, limit) : {};
    json(200, (await route[2](params, body)) ?? { ok: true });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    json(status, { error: status === 500 ? 'שגיאת שרת' : e.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Yacht tasks server: http://localhost:${PORT}`);
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  on your network: http://${a.address}:${PORT}`);
    }
  }
});
