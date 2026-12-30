// Fills a running server with demo data for the sail diary, GPS log, faults, crew phones and shop links.
// Use it on a demo database, not the real one:
//   DATABASE_URL=postgres://yacht:yacht@localhost:5432/yacht_demo PORT=3100 node server/index.mjs
//   node scripts/mock_data.mjs http://localhost:3100
const BASE = (process.argv[2] || 'http://localhost:3100').replace(/\/$/, '');

async function api(method, path, body) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${data.error || res.status}`);
  return data;
}

const p = (n) => String(n).padStart(2, '0');
/** A local 'YYYY-MM-DDTHH:MM', `days` before today at the given time */
function stamp(daysAgo, h, m = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(h)}:${p(m)}`;
}
const addMin = (s, min) => {
  const d = new Date(s);
  d.setMinutes(d.getMinutes() + min);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

// ---- crew (second phone on some) ----
const people = [
  { name: 'Omri Cohen', role: 'skipper', phone: '050-1111111', phone2: '03-5555555', passport_no: '31234567',
    passport_country: 'Israel', passport_expiry: '2029-04-30', birth_year: 1980 },
  { name: 'Dana Levi', role: 'crew', phone: '052-2222222', phone2: '054-9999999 (emergency)', passport_no: '29876543',
    passport_country: 'Israel', passport_expiry: '2027-03-01', birth_year: 1986 },
  { name: 'Yossi Mizrahi', role: 'crew', phone: '053-3333333', passport_no: '27770001', passport_country: 'Israel',
    passport_expiry: '2026-12-01', birth_year: 1975 },
  { name: 'Anna Schmidt', role: 'guest', phone: '+49 151 2345678', phone2: '+49 30 1234567', passport_no: 'C01X00T47',
    passport_country: 'Germany', passport_expiry: '2031-08-15', birth_year: 1992 },
  { name: 'Noa Peretz', role: 'guest', phone: '058-4444444' },
];
const crew = [];
for (const c of people) crew.push(await api('POST', '/crew', c));
const id = (name) => ({ crew_id: crew.find((c) => c.name.startsWith(name)).id });

// ---- sails ----
const sails = [
  // One voyage with three legs and a crew change on the way
  { days: 100, h: 6, dur: 2160, from: 'Ashkelon', to: 'Larnaca', nm: 190, eng: [1150, 1162], wind: [14, 20, 'NW'], waves: 1.2,
    weather: 'clear', crew: ['Omri', 'Dana', 'Yossi'], notes: 'Overnight passage.', voyage: 'aegean', title: 'קיץ ביוון' },
  { days: 95, h: 5, dur: 3000, from: 'Larnaca', to: 'Rhodes', nm: 270, eng: [1162, 1180], wind: [16, 24, 'W'], waves: 1.6,
    weather: 'partly', crew: ['Omri', 'Dana', 'Anna'], notes: 'Yossi flew home, Anna joined.', voyage: 'aegean' },
  { days: 90, h: 8, dur: 720, from: 'Rhodes', to: 'Kos', nm: 62, eng: [1180, 1185], wind: [18, 27, 'N'], waves: 1.3,
    weather: 'clear', crew: ['Omri', 'Anna'], notes: 'Meltemi on the nose.', voyage: 'aegean' },
  { days: 40, h: 8, dur: 420, from: 'Herzliya Marina', to: 'Jaffa Port', nm: 14.5, eng: [1200, 1202.5], wind: [12, 18, 'W'],
    waves: 0.8, weather: 'clear', crew: ['Omri', 'Dana', 'Anna'], notes: 'Nice beam reach, lunch at anchor off Jaffa.' },
  { days: 21, h: 7, m: 30, dur: 600, from: 'Jaffa Port', to: 'Ashdod Marina', nm: 22, eng: [1202.5, 1206], wind: [18, 26, 'SW'],
    waves: 1.5, weather: 'partly', crew: ['Omri', 'Yossi', 'Noa'], notes: 'Choppy. Bilge alarm went off twice.' },
  { days: 6, h: 9, dur: 300, from: 'Ashdod Marina', to: 'Ashdod Marina', nm: 9.2, eng: [1206, 1207.2], wind: [8, 11, 'NW'],
    waves: 0.4, weather: 'clear', crew: ['Omri', 'Dana', 'Yossi', 'Anna'], notes: 'Day sail with guests.' },
  // Ongoing sail: left this morning, no arrival yet, so the GPS auto-log can be tried on it
  { days: 0, h: 7, from: 'Ashdod Marina', to: 'Herzliya Marina', eng: [1207.2, null], wind: [10, 14, 'N'], weather: 'cloudy',
    crew: ['Omri', 'Dana'], notes: 'Heading back north.' },
];

const made = [];
const voyages = {};
for (const s of sails) {
  const depart = stamp(s.days, s.h, s.m || 0);
  const sail = await api('POST', '/sails', {
    depart_at: depart, arrive_at: s.dur ? addMin(depart, s.dur) : null, from_place: s.from, to_place: s.to,
    engine_start: s.eng[0], engine_end: s.eng[1], distance_nm: s.nm ?? null,
    wind_speed: s.wind[0], wind_gust: s.wind[1], wind_dir: s.wind[2], wave_height: s.waves ?? null, weather: s.weather,
    notes: s.notes, crew: s.crew.map(id), title: s.title, voyage_id: voyages[s.voyage],
  });
  if (s.voyage) voyages[s.voyage] = sail.voyage_id;
  made.push({ ...s, sail, depart });
}

// ---- GPS position log: a track every 30 minutes along the coast ----
const coast = {
  'Herzliya Marina': [32.1636, 34.7953], 'Jaffa Port': [32.0539, 34.7503], 'Ashdod Marina': [31.8016, 34.6370],
  Ashkelon: [31.6810, 34.5560], Larnaca: [34.9170, 33.6400], Rhodes: [36.4510, 28.2270], Kos: [36.8950, 27.2880],
};
for (const m of made) {
  const [la1, lo1] = coast[m.from];
  const [la2, lo2] = m.from === m.to ? [la1 - 0.06, lo1 - 0.08] : coast[m.to];
  const steps = m.dur ? Math.floor(m.dur / 30) : 4;
  for (let i = 0; i <= steps; i++) {
    // Out-and-back sails turn around half way; others go straight, a little offshore in the middle
    const f = m.from === m.to ? 1 - Math.abs(1 - (2 * i) / steps) : i / steps;
    const off = Math.sin(Math.PI * f) * 0.05;
    const entry = {
      at: addMin(m.depart, i * 30), lat: +(la1 + (la2 - la1) * f).toFixed(5), lon: +(lo1 + (lo2 - lo1) * f - off).toFixed(5),
      accuracy: 5 + (i % 4) * 3, speed_kn: i === 0 || i === steps ? 0 : +(4 + ((i * 7) % 30) / 10).toFixed(1),
      course: 200, auto: i > 0,
    };
    if (i === 0) entry.note = 'Left the dock';
    if (m.days === 21 && i === 6) Object.assign(entry, { note: 'Bilge alarm' });
    await api('POST', `/sails/${m.sail.id}/log`, entry);
  }
  // One entry written without a GPS fix
  if (m.days === 21) await api('POST', `/sails/${m.sail.id}/log`, { at: addMin(m.depart, 95), note: 'לא התקבל מיקום GPS', auto: true });
}

// ---- faults: different types, some linked to sails, some fixed, with solutions and prices ----
const sailOf = (days) => made.find((m) => m.days === days);
const faults = [
  { title: 'משאבת השיפוליים לא עובדת', type: 'תקלה חמורה', area: 'חשמל', sail: 21, cost: 180, currency: 'EUR',
    description: 'אזעקת שיפוליים פעמיים בדרך לאשדוד. המשאבה לא מתניעה.', solution: 'הוחלף מצוף (float switch) ונוקה מסנן היניקה.', done: true },
  { title: 'אפוד הצלה עם בלון גז פג תוקף', type: 'בטיחות', area: 'בטיחות', sail: 40, cost: 95, currency: 'ILS',
    description: 'נמצא בבדיקה לפני היציאה.', solution: 'הוחלף ערכת חימוש (re-arm kit).', done: true },
  { title: 'דליפה קטנה מהחלון הקדמי', type: 'תקלה', area: 'גוף', sail: 6, description: 'טפטוף לתא הקדמי כשיש גלים.' },
  { title: 'נורת ניווט ירכתיים שרופה', type: 'תקלה קלה', area: 'חשמל', sail: 21, cost: 35, currency: 'ILS',
    solution: 'הוחלפה נורת LED.', done: true },
  { title: 'רעידות במנוע בסיבובים גבוהים', type: 'תקלה חמורה', area: 'מנוע', sail: 0, description: 'מעל 2400 סל״ד. לבדוק תושבות מנוע ופרופלור.' },
  { title: 'כבל חשמל של הכננת חשוף', type: 'בטיחות', area: 'סיפון', daysAgo: 60, cost: 240, currency: 'ILS',
    solution: 'הוחלף כבל ומפסק חדש.', done: true },
  { title: 'מד עומק מציג קריאות קפיצות', type: 'תקלה', area: 'אלקטרוניקה', daysAgo: 3 },
];
const iso = (daysAgo) => stamp(daysAgo, 12).slice(0, 10);
for (const f of faults) {
  const m = f.sail != null ? sailOf(f.sail) : null;
  const t = await api('POST', '/tasks', {
    title: f.title, type: f.type, area: f.area, description: f.description || '', solution: f.solution || '',
    priority: { 'תקלה חמורה': 1, 'בטיחות': 2, 'תקלה': 2, 'תקלה קלה': 3 }[f.type],
    fault_date: m ? m.depart.slice(0, 10) : iso(f.daysAgo), sail_id: m?.sail.id ?? null,
    cost: f.cost ?? null, currency: f.currency || 'ILS',
  });
  if (f.done) await api('PATCH', `/tasks/${t.id}`, { status: 'done' });
}

// ---- inventory with shop links ----
const items = [
  { name: 'אימפלר משאבת מים (Jabsco)', area: 'מנוע', part_no: '1210-0001', qty: 2, min_qty: 1, unit: 'יח׳', price: 38,
    links: ['https://www.svb24.com/en/', 'https://www.amazon.com/s?k=jabsco+impeller', 'https://www.ebay.com/sch/i.html?_nkw=jabsco+impeller'] },
  { name: 'מצוף למשאבת שיפוליים', area: 'חשמל', part_no: 'RULE-35A', qty: 0, min_qty: 1, unit: 'יח׳', price: 45,
    links: ['https://www.amazon.com/s?k=rule+35a+float+switch'] },
  { name: 'ערכת חימוש לאפוד הצלה', area: 'בטיחות', part_no: 'UML-MK5', qty: 1, min_qty: 2, unit: 'יח׳', price: 28,
    links: ['www.svb24.com', 'https://www.force4.co.uk/'] },
  { name: 'נורת LED לפנס ניווט', area: 'חשמל', qty: 3, unit: 'יח׳', price: 12 },
];
for (const i of items) await api('POST', '/inventory', i);

// ---- euro rate from the Bank of Israel ----
const rate = await api('POST', '/settings/eur_rate/refresh').catch((e) => ({ error: e.message }));

console.log(`Added ${crew.length} people, ${made.length} sail legs with GPS logs, ${faults.length} faults, ${items.length} inventory items.`);
console.log('Euro rate:', rate);
