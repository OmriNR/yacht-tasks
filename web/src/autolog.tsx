import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from './api';
import { useStore } from './store';
import type { SailLogEntry } from './types';

/** Minutes between automatic position-log entries */
export const LOG_EVERY_MIN = 30;

// Which sail this device is logging, kept per device (each phone logs where it is)
const KEY = 'autolog-sail';
const listeners = new Set<() => void>();
const read = () => Number(localStorage.getItem(KEY)) || null;

export function setAutoLogSail(id: number | null) {
  if (id) localStorage.setItem(KEY, String(id));
  else localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}

export function useAutoLogSail() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, read);
}

/** A local wall-clock time as 'YYYY-MM-DDTHH:MM' (like the sail's times). */
export function localStamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Read the GPS once. Always returns an entry with the time; the position is left out (with a note why) when there's none. */
export function capturePosition(): Promise<Partial<SailLogEntry>> {
  const at = localStamp();
  if (!window.isSecureContext || !navigator.geolocation) {
    return Promise.resolve({ at, note: 'אין גישה ל-GPS (האתר צריך לרוץ ב-HTTPS)' });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => resolve({
        at,
        lat: c.latitude,
        lon: c.longitude,
        accuracy: c.accuracy != null ? Math.round(c.accuracy) : null,
        // m/s to knots
        speed_kn: c.speed != null && Number.isFinite(c.speed) ? Math.round(c.speed * 1.943844 * 10) / 10 : null,
        course: c.heading != null && Number.isFinite(c.heading) ? Math.round(c.heading) : null,
      }),
      (e) => resolve({
        at,
        note: e.code === e.PERMISSION_DENIED ? 'לא ניתנה הרשאת מיקום' : 'לא התקבל מיקום GPS',
      }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
  });
}

const minutesSince = (stamp: string) => (Date.now() - new Date(stamp).getTime()) / 60000;

/**
 * Writes a position-log entry every half hour for the sail being logged on this device. Browsers only run
 * the app while it's open, so when the phone was asleep the entry is written as soon as the app is opened again.
 */
export function AutoLogger() {
  const { state, run } = useStore();
  const sailId = useAutoLogSail();
  const busy = useRef(false);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    if (!sailId) return;
    const tick = async () => {
      const s = latest.current;
      const sail = s.sails.find((x) => x.id === sailId);
      // The sail was deleted, or it has ended: stop
      if (!sail || (sail.arrive_at && minutesSince(sail.arrive_at) > 0)) {
        setAutoLogSail(null);
        return;
      }
      const last = s.log.filter((e) => e.sail_id === sailId).reduce<string | null>((m, e) => (!m || e.at > m ? e.at : m), null);
      if (busy.current || (last && minutesSince(last) < LOG_EVERY_MIN - 0.5)) return;
      busy.current = true;
      try {
        const entry = await capturePosition();
        if (read() === sailId) await run(() => api.addLog(sailId, { ...entry, auto: true }));
      } finally {
        busy.current = false;
      }
    };
    tick();
    const timer = setInterval(tick, 60000);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sailId, run]);

  return null;
}

/** 32°09.92′N 034°48.08′E, the way positions are written at sea. */
export function fmtPosition(lat: number, lon: number) {
  const part = (v: number, deg: number, pos: string, neg: string) => {
    // Work in hundredths of a minute so rounding can't give 60.00′
    const total = Math.round(Math.abs(v) * 6000);
    const d = Math.floor(total / 6000);
    const m = ((total % 6000) / 100).toFixed(2).padStart(5, '0');
    return `${String(d).padStart(deg, '0')}°${m}′${v >= 0 ? pos : neg}`;
  };
  return `${part(lat, 2, 'N', 'S')} ${part(lon, 3, 'E', 'W')}`;
}

export const mapUrl = (lat: number, lon: number) => `https://www.google.com/maps?q=${lat},${lon}`;
