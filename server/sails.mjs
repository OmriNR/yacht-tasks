// Sail diary: voyages, their legs (the "sails" table), the people who sailed (crew), and photos.
import { tx, all, one, ph } from './db.mjs';
import { HttpError, readMeter, writeMeter } from './tasks.mjs';

const NUM = ['engine_start', 'engine_end', 'distance_nm', 'avg_speed', 'max_speed', 'wind_speed', 'wind_gust',
  'wave_height', 'fuel_added'];
const TEXT = ['from_place', 'to_place', 'wind_dir', 'weather', 'notes'];
const STAMP = ['depart_at', 'arrive_at'];
const WIND_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const ROLES = ['skipper', 'crew', 'guest'];
const nowIso = () => new Date().toISOString();

function sailFields(body) {
  const out = {};
  for (const k of NUM) {
    if (!(k in body)) continue;
    const v = body[k] === '' || body[k] == null ? null : Number(body[k]);
    if (v != null && (!Number.isFinite(v) || v < 0)) throw new HttpError(400, 'ערך מספרי לא חוקי');
    out[k] = v;
  }
  for (const k of TEXT) {
    if (!(k in body)) continue;
    const v = body[k] == null ? '' : String(body[k]).trim();
    // wind_dir and weather are pick-lists: empty means "not recorded"
    out[k] = v || (['wind_dir', 'weather'].includes(k) ? null : '');
  }
  for (const k of STAMP) {
    if (!(k in body)) continue;
    const v = body[k] || null;
    if (v != null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) throw new HttpError(400, 'זמן לא חוקי');
    out[k] = v;
  }
  if ('wind_dir' in out && out.wind_dir && !WIND_DIRS.includes(out.wind_dir)) throw new HttpError(400, 'כיוון רוח לא חוקי');
  if ('cover_photo_id' in body) out.cover_photo_id = body.cover_photo_id == null ? null : parseInt(body.cover_photo_id, 10);
  return out;
}

function checkOrder(s) {
  if (s.depart_at && s.arrive_at && s.arrive_at < s.depart_at) throw new HttpError(400, 'זמן ההגעה לפני זמן היציאה');
  if (s.engine_start != null && s.engine_end != null && s.engine_end < s.engine_start) {
    throw new HttpError(400, 'שעות המנוע בסיום נמוכות מבתחילה');
  }
}

/** [{crew_id}] -> replace the sail's participants. (Their role comes from their card, not from the sail.) */
async function setCrew(c, sailId, list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'רשימת משתתפים לא חוקית');
  await c.query('DELETE FROM sail_crew WHERE sail_id = $1', [sailId]);
  const seen = new Set();
  for (const p of list) {
    const crewId = parseInt(p.crew_id, 10);
    if (!crewId || seen.has(crewId)) continue;
    seen.add(crewId);
    await c.query('INSERT INTO sail_crew (sail_id, crew_id) VALUES ($1, $2)', [sailId, crewId]);
  }
}

/**
 * Keep the boat's meters in step with the diary: the engine-hours meter moves up to the sail's end reading,
 * and the miles meter moves by however much the sail's distance changed.
 */
async function syncMeters(c, before, after) {
  const hours = await readMeter(c, 'engine_hours');
  if (after.engine_end != null && (hours == null || after.engine_end > hours)) {
    await writeMeter(c, 'engine_hours', after.engine_end);
  }
  const delta = (after.distance_nm || 0) - (before?.distance_nm || 0);
  const nm = await readMeter(c, 'nm');
  if (delta && nm != null) await writeMeter(c, 'nm', Math.max(0, nm + delta));
  else if (delta > 0 && nm == null && !before) await writeMeter(c, 'nm', delta);
}

const voyageTitle = (v) => String(v ?? '').trim().slice(0, 200);

const newVoyage = async (c, title = '') =>
  (await one(c, 'INSERT INTO voyages (title) VALUES ($1) RETURNING id', [voyageTitle(title)])).id;

async function existingVoyage(c, id) {
  const v = await one(c, 'SELECT id FROM voyages WHERE id = $1', [parseInt(id, 10) || 0]);
  if (!v) throw new HttpError(404, 'ההפלגה לא נמצאה');
  return v.id;
}

/** A voyage only exists through its legs: remove it when the last one is gone. */
const dropIfEmpty = (c, id) =>
  c.query('DELETE FROM voyages WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM sails WHERE voyage_id = $1)', [id]);

export async function updateVoyage(pool, id, body) {
  const row = await one(pool, 'UPDATE voyages SET title = $1, updated_at = $2 WHERE id = $3 RETURNING *',
    [voyageTitle(body.title), nowIso(), id]);
  if (!row) throw new HttpError(404, 'ההפלגה לא נמצאה');
  return row;
}

/** Deletes the voyage with all its legs. Faults found on them stay, without the link. */
export function deleteVoyage(id) {
  return tx((c) => c.query('DELETE FROM voyages WHERE id = $1', [id]));
}

/** Add a leg: to the voyage in body.voyage_id, or as the first leg of a new voyage named body.title. */
export function createSail(body) {
  const f = sailFields(body);
  checkOrder(f);
  return tx(async (c) => {
    const now = nowIso();
    f.voyage_id = body.voyage_id ? await existingVoyage(c, body.voyage_id) : await newVoyage(c, body.title);
    const keys = [...Object.keys(f), 'created_at', 'updated_at'];
    const sail = await one(c, `INSERT INTO sails (${keys.join(',')}) VALUES (${ph(keys.length)}) RETURNING *`,
      [...Object.values(f), now, now]);
    if (body.crew) await setCrew(c, sail.id, body.crew);
    await syncMeters(c, null, sail);
    return sail;
  });
}

/** voyage_id moves the leg to another voyage; 'new' splits it off into a voyage of its own. */
export function updateSail(id, body) {
  const f = sailFields(body);
  return tx(async (c) => {
    const before = await one(c, 'SELECT * FROM sails WHERE id = $1', [id]);
    if (!before) throw new HttpError(404, 'ההפלגה לא נמצאה');
    checkOrder({ ...before, ...f });
    if (body.voyage_id) f.voyage_id = body.voyage_id === 'new' ? await newVoyage(c) : await existingVoyage(c, body.voyage_id);
    const keys = Object.keys(f);
    if (keys.length) {
      await c.query(`UPDATE sails SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = $${keys.length + 1}
        WHERE id = $${keys.length + 2}`, [...Object.values(f), nowIso(), id]);
    }
    if (f.voyage_id && f.voyage_id !== before.voyage_id) await dropIfEmpty(c, before.voyage_id);
    if (body.crew) await setCrew(c, id, body.crew);
    const after = await one(c, 'SELECT * FROM sails WHERE id = $1', [id]);
    await syncMeters(c, before, after);
    return after;
  });
}

export function deleteSail(id) {
  return tx(async (c) => {
    const row = await one(c, 'DELETE FROM sails WHERE id = $1 RETURNING voyage_id', [id]);
    if (row) await dropIfEmpty(c, row.voyage_id);
  });
}

const NAME_RE = /^[A-Za-z][A-Za-z .'-]*$/;

function crewFields(body) {
  const out = {};
  if ('name' in body) {
    out.name = String(body.name || '').trim().replace(/\s+/g, ' ');
    if (!out.name) throw new HttpError(400, 'חסר שם');
    if (!NAME_RE.test(out.name)) throw new HttpError(400, 'את השם יש לכתוב באנגלית, כמו בדרכון');
  }
  for (const k of ['passport_no', 'passport_country', 'phone', 'phone2']) {
    if (k in body) out[k] = String(body[k] ?? '').trim();
  }
  if ('passport_no' in out) out.passport_no = out.passport_no.toUpperCase().replace(/\s+/g, '');
  if ('role' in body) {
    if (!ROLES.includes(body.role)) throw new HttpError(400, 'תפקיד לא חוקי');
    out.role = body.role;
  }
  if ('passport_expiry' in body) {
    const v = body.passport_expiry || null;
    if (v != null && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, 'תאריך תפוגה לא חוקי');
    out.passport_expiry = v;
  }
  if ('birth_year' in body) {
    const y = body.birth_year === '' || body.birth_year == null ? null : parseInt(body.birth_year, 10);
    if (y != null && (!(y >= 1900) || y > new Date().getFullYear())) throw new HttpError(400, 'שנת לידה לא חוקית');
    out.birth_year = y;
  }
  return out;
}

export async function createCrew(pool, body) {
  const f = crewFields(body);
  if (!f.name) throw new HttpError(400, 'חסר שם');
  const keys = Object.keys(f);
  return one(pool, `INSERT INTO crew (${keys.join(',')}) VALUES (${ph(keys.length)}) RETURNING *`, Object.values(f));
}

export async function updateCrew(pool, id, body) {
  const f = crewFields(body);
  const keys = Object.keys(f);
  const row = keys.length
    ? await one(pool, `UPDATE crew SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} RETURNING *`,
      [...Object.values(f), id])
    : await one(pool, 'SELECT * FROM crew WHERE id = $1', [id]);
  if (!row) throw new HttpError(404, 'לא נמצא');
  return row;
}

export async function deleteCrew(pool, id) {
  await pool.query('DELETE FROM crew WHERE id = $1', [id]);
}

const MAX_IMAGE = 4 * 1024 * 1024;
function jpeg(b64, what) {
  const buf = Buffer.from(String(b64 || ''), 'base64');
  // The browser re-encodes every photo as JPEG before upload; anything else is refused
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new HttpError(400, `${what}: קובץ לא תקין`);
  if (buf.length > MAX_IMAGE) throw new HttpError(413, 'התמונה גדולה מדי');
  return buf;
}

export function addPhoto(sailId, body) {
  const image = jpeg(body.image, 'תמונה');
  const thumb = jpeg(body.thumb, 'תמונה מוקטנת');
  const width = parseInt(body.width, 10), height = parseInt(body.height, 10);
  if (!(width > 0 && height > 0)) throw new HttpError(400, 'מידות תמונה חסרות');
  return tx(async (c) => {
    const sail = await one(c, 'SELECT id, cover_photo_id FROM sails WHERE id = $1', [sailId]);
    if (!sail) throw new HttpError(404, 'ההפלגה לא נמצאה');
    const row = await one(c, `INSERT INTO sail_photos (sail_id, image, thumb, width, height, caption)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, sail_id, width, height, caption, created_at`,
    [sailId, image, thumb, width, height, String(body.caption || '')]);
    // The first photo becomes the cover
    if (!sail.cover_photo_id) await c.query('UPDATE sails SET cover_photo_id = $1 WHERE id = $2', [row.id, sailId]);
    return row;
  });
}

export async function updatePhoto(pool, id, body) {
  const row = await one(pool, `UPDATE sail_photos SET caption = $1 WHERE id = $2
    RETURNING id, sail_id, width, height, caption, created_at`, [String(body.caption ?? ''), id]);
  if (!row) throw new HttpError(404, 'התמונה לא נמצאה');
  return row;
}

export function deletePhoto(id) {
  return tx(async (c) => {
    const p = await one(c, 'DELETE FROM sail_photos WHERE id = $1 RETURNING sail_id', [id]);
    if (!p) return;
    // If it was the cover, the oldest remaining photo takes its place
    await c.query(`UPDATE sails SET cover_photo_id = (SELECT id FROM sail_photos WHERE sail_id = $1 ORDER BY id LIMIT 1)
      WHERE id = $1 AND (cover_photo_id = $2 OR cover_photo_id IS NULL)`, [p.sail_id, id]);
  });
}

export async function photoBytes(pool, id, thumb) {
  const row = await one(pool, `SELECT ${thumb ? 'thumb' : 'image'} AS data FROM sail_photos WHERE id = $1`, [id]);
  if (!row) throw new HttpError(404, 'התמונה לא נמצאה');
  return row.data;
}

const finite = (v, lo, hi) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

/** A position-log entry: the boat-local time, and the GPS fix when there was one. */
export async function addLog(pool, sailId, body) {
  const at = String(body.at || '');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) throw new HttpError(400, 'זמן לא חוקי');
  const lat = finite(body.lat, -90, 90), lon = finite(body.lon, -180, 180);
  if ((lat == null) !== (lon == null)) throw new HttpError(400, 'מיקום לא חוקי');
  const sail = await one(pool, 'SELECT id FROM sails WHERE id = $1', [sailId]);
  if (!sail) throw new HttpError(404, 'ההפלגה לא נמצאה');
  return one(pool, `INSERT INTO sail_log (sail_id, at, lat, lon, accuracy, speed_kn, course, note, auto)
    VALUES (${ph(9)}) RETURNING *`, [sailId, at, lat, lon, finite(body.accuracy, 0, 1e6), finite(body.speed_kn, 0, 200),
    finite(body.course, 0, 360), String(body.note ?? '').slice(0, 2000), !!body.auto]);
}

export async function updateLog(pool, id, body) {
  const row = await one(pool, 'UPDATE sail_log SET note = $1 WHERE id = $2 RETURNING *', [String(body.note ?? '').slice(0, 2000), id]);
  if (!row) throw new HttpError(404, 'הרשומה לא נמצאה');
  return row;
}

export async function deleteLog(pool, id) {
  await pool.query('DELETE FROM sail_log WHERE id = $1', [id]);
}

/** Everything the diary screens need, without the image bytes. */
export async function sailState(pool) {
  const [voyages, sails, crew, links, photos, log] = await Promise.all([
    all(pool, 'SELECT id, title FROM voyages ORDER BY id'),
    all(pool, 'SELECT * FROM sails ORDER BY depart_at DESC NULLS FIRST, id DESC'),
    all(pool, 'SELECT * FROM crew ORDER BY name'),
    all(pool, 'SELECT sc.sail_id, sc.crew_id, c.role FROM sail_crew sc JOIN crew c ON c.id = sc.crew_id'),
    all(pool, 'SELECT id, sail_id, width, height, caption, created_at FROM sail_photos ORDER BY id'),
    all(pool, 'SELECT * FROM sail_log ORDER BY at, id'),
  ]);
  for (const s of sails) {
    s.crew = links.filter((l) => l.sail_id === s.id).map(({ crew_id, role }) => ({ crew_id, role }));
  }
  return { voyages, sails, crew, photos, log };
}
