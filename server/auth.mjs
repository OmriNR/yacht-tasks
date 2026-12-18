// Single shared password, kept in the APP_PASSWORD environment variable.
// A successful login sets a signed cookie that lasts a year. Changing the password logs everyone out.
import crypto from 'node:crypto';

const PASSWORD = process.env.APP_PASSWORD || '';
export const AUTH_ENABLED = PASSWORD.length > 0;

const COOKIE = 'yacht_session';
const MAX_AGE = 365 * 24 * 3600; // seconds
const KEY = crypto.createHash('sha256').update(`yacht-session:${PASSWORD}`).digest();

const sign = (payload) => crypto.createHmac('sha256', KEY).update(payload).digest('base64url');
const sameBytes = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function readCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

export function isAuthed(req) {
  if (!AUTH_ENABLED) return true;
  const value = readCookie(req);
  if (!value) return false;
  const [expires, sig] = value.split('.');
  return !!sig && sameBytes(sig, sign(expires)) && Number(expires) > Date.now() / 1000;
}

function cookieHeader(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

// Slow down password guessing: at most 10 failed attempts per IP per 15 minutes,
// and at most 100 failed attempts in total per 15 minutes (in case IPs are faked).
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const PER_IP = 10;
const GLOBAL = 100;
let globalFails = { count: 0, since: 0 };

// The proxy in front of the app (Render, nginx, Apache) puts the real visitor address last in
// X-Forwarded-For. Earlier entries come from the visitor and can be faked, so they are ignored.
const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;

const TOO_MANY = [429, { error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות' }];

/** Returns [status, body, headers]. */
export function login(req, password) {
  const ip = clientIp(req);
  const now = Date.now();
  for (const [k, f] of failures) if (now - f.since > WINDOW_MS) failures.delete(k);
  if (now - globalFails.since > WINDOW_MS) globalFails = { count: 0, since: now };
  if (globalFails.count >= GLOBAL || (failures.get(ip)?.count ?? 0) >= PER_IP) return TOO_MANY;

  const given = crypto.createHash('sha256').update(String(password ?? '')).digest();
  const expected = crypto.createHash('sha256').update(PASSWORD).digest();
  if (!AUTH_ENABLED || !crypto.timingSafeEqual(given, expected)) {
    const cur = failures.get(ip) || { count: 0, since: now };
    cur.count++;
    failures.set(ip, cur);
    globalFails.count++;
    return [401, { error: 'סיסמה שגויה' }];
  }
  failures.delete(ip);
  const expires = String(Math.floor(now / 1000) + MAX_AGE);
  return [200, { ok: true }, { 'Set-Cookie': cookieHeader(req, `${expires}.${sign(expires)}`, MAX_AGE) }];
}

export const logoutHeaders = (req) => ({ 'Set-Cookie': cookieHeader(req, '', 0) });
