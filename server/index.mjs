import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { db, seedIfEmpty, tx } from './db.mjs';
import { HttpError, createTask, updateTask, deleteTask, setMeter } from './tasks.mjs';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DIST = path.resolve(import.meta.dirname, '../web/dist');

if (process.argv.includes('--reseed')) {
  console.log(seedIfEmpty({ force: true }) ? 'Database re-seeded from data/seed.json' : 'data/seed.json not found');
  process.exit(0);
}
if (seedIfEmpty()) console.log('Seeded database from data/seed.json');

const INV_FIELDS = ['name', 'area', 'part_no', 'qty', 'min_qty', 'unit', 'price', 'notes'];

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
  if ('qty' in out && out.qty == null) out.qty = 0;
  if ('name' in out && !out.name.trim()) throw new HttpError(400, 'חסר שם פריט');
  return out;
}

function state() {
  return {
    tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
    inventory: db.prepare('SELECT * FROM inventory ORDER BY area, name').all(),
    meters: Object.fromEntries(db.prepare('SELECT key, value, updated_at FROM meters').all()
      .map((m) => [m.key, { value: m.value, updated_at: m.updated_at }])),
  };
}

const routes = [
  ['GET', /^\/api\/state$/, () => state()],
  ['POST', /^\/api\/tasks$/, (_, body) => createTask(body)],
  ['PATCH', /^\/api\/tasks\/(\d+)$/, ([id], body) => updateTask(Number(id), body)],
  ['DELETE', /^\/api\/tasks\/(\d+)$/, ([id]) => deleteTask(Number(id))],
  ['PUT', /^\/api\/meters\/(\w+)$/, ([key], body) => setMeter(key, body.value)],
  ['POST', /^\/api\/inventory$/, (_, body) => {
    const f = inventoryFields(body);
    if (!f.name) throw new HttpError(400, 'חסר שם פריט');
    const keys = Object.keys(f);
    const r = db.prepare(`INSERT INTO inventory (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...keys.map((k) => f[k]));
    return db.prepare('SELECT * FROM inventory WHERE id = ?').get(r.lastInsertRowid);
  }],
  ['PATCH', /^\/api\/inventory\/(\d+)$/, ([id], body) => tx(() => {
    const f = inventoryFields(body);
    const keys = Object.keys(f);
    if (keys.length) {
      db.prepare(`UPDATE inventory SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
        .run(...keys.map((k) => f[k]), Number(id));
    }
    const row = db.prepare('SELECT * FROM inventory WHERE id = ?').get(Number(id));
    if (!row) throw new HttpError(404, 'פריט לא נמצא');
    return row;
  })],
  ['DELETE', /^\/api\/inventory\/(\d+)$/, ([id]) => { db.prepare('DELETE FROM inventory WHERE id = ?').run(Number(id)); }],
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

function serveStatic(req, res) {
  if (!fs.existsSync(DIST)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Frontend not built. Run "npm run build", or use "npm run dev" for development.');
  }
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(DIST, urlPath);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(DIST, 'index.html');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) reject(new HttpError(413, 'Payload too large'));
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
  const { pathname } = new URL(req.url, 'http://x');
  if (!pathname.startsWith('/api/')) return serveStatic(req, res);
  try {
    const route = routes.find(([m, re]) => m === req.method && re.test(pathname));
    if (!route) throw new HttpError(404, 'Not found');
    const params = pathname.match(route[1]).slice(1);
    const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : {};
    const result = route[2](params, body);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(result ?? { ok: true }));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: e.message }));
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
