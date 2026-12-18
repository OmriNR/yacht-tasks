// Euro -> shekel exchange rates from the Bank of Israel (the official representative rate, שער יציג).
// There is no rate on weekends and holidays, so a date uses the latest rate published on or before it.

const URL_BASE = 'https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_EUR_ILS';

/** date 'YYYY-MM-DD' -> rate, for every day fetched so far */
const cache = new Map();

const shift = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Load all published rates between two dates into the cache. */
async function load(from, to) {
  const res = await fetch(`${URL_BASE}?startperiod=${from}&endperiod=${to}&format=csv`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Bank of Israel ${res.status}`);
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const cols = head.split(',');
  const iDate = cols.indexOf('TIME_PERIOD'), iRate = cols.indexOf('OBS_VALUE');
  if (iDate < 0 || iRate < 0) throw new Error('Unexpected Bank of Israel response');
  for (const line of lines) {
    const c = line.split(',');
    const rate = Number(c[iRate]);
    if (rate > 0) cache.set(c[iDate], rate);
  }
}

function lookup(date) {
  let best = null;
  for (const [d, r] of cache) if (d <= date && d >= shift(date, -10) && (!best || d > best.date)) best = { date: d, rate: r };
  return best;
}

/**
 * The representative EUR rate for a date: { date, rate } where `date` is the day the rate was published.
 * Fetches the ten days up to the date, enough to cover a weekend plus holidays.
 */
export async function eurRateOn(date) {
  const today = new Date().toISOString().slice(0, 10);
  const day = date > today ? today : date;
  let hit = lookup(day);
  // Today's rate is published in the afternoon; until then, yesterday's is the latest
  if (!hit || (hit.date !== day && day >= shift(today, -1))) {
    await load(shift(day, -10), day);
    hit = lookup(day);
  }
  if (!hit) throw new Error(`No Bank of Israel rate for ${date}`);
  return hit;
}

/** Fetch a whole span at once (used to lock many old costs in one go). */
export const preloadRates = (from, to) => load(shift(from, -10), to);
