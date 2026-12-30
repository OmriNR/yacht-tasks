import type { AppState, CrewMember, InventoryItem, MeterKey, Sail, SailLogEntry, SailPhoto, Task, VoyageRow } from './types';

/** Thrown when the server wants the user to log in (again). */
export class AuthError extends Error {}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/login') throw new AuthError(data.error || 'נדרשת התחברות');
  if (!res.ok) throw new Error(data.error || `שגיאה ${res.status}`);
  return data as T;
}

export const api = {
  login: (password: string) => req('POST', '/api/login', { password }),
  logout: () => req('POST', '/api/logout'),
  state: () => req<AppState>('GET', '/api/state'),
  createTask: (t: Partial<Task>) => req<Task>('POST', '/api/tasks', t),
  updateTask: (id: number, patch: Partial<Task>) => req<Task>('PATCH', `/api/tasks/${id}`, patch),
  deleteTask: (id: number) => req('DELETE', `/api/tasks/${id}`),
  setMeter: (key: MeterKey, value: number) => req('PUT', `/api/meters/${key}`, { value }),
  setSetting: (key: 'eur_rate', value: number) => req('PUT', `/api/settings/${key}`, { value }),
  refreshEurRate: () => req<{ rate: number; date: string }>('POST', '/api/settings/eur_rate/refresh'),
  createItem: (i: Partial<InventoryItem>) => req<InventoryItem>('POST', '/api/inventory', i),
  updateItem: (id: number, patch: Partial<InventoryItem>) => req<InventoryItem>('PATCH', `/api/inventory/${id}`, patch),
  deleteItem: (id: number) => req('DELETE', `/api/inventory/${id}`),
  updateVoyage: (id: number, patch: { title: string }) => req<VoyageRow>('PATCH', `/api/voyages/${id}`, patch),
  deleteVoyage: (id: number) => req('DELETE', `/api/voyages/${id}`),
  /** Without a voyage_id, a new voyage (with this title) is created for the leg */
  createSail: (s: Partial<Sail> & { title?: string }) => req<Sail>('POST', '/api/sails', s),
  updateSail: (id: number, patch: Partial<Sail>) => req<Sail>('PATCH', `/api/sails/${id}`, patch),
  /** Move a leg to another voyage, or to a new one of its own */
  moveSail: (id: number, voyage_id: number | 'new') => req<Sail>('PATCH', `/api/sails/${id}`, { voyage_id }),
  deleteSail: (id: number) => req('DELETE', `/api/sails/${id}`),
  addPhoto: (sailId: number, p: { image: string; thumb: string; width: number; height: number }) =>
    req<SailPhoto>('POST', `/api/sails/${sailId}/photos`, p),
  updatePhoto: (id: number, caption: string) => req<SailPhoto>('PATCH', `/api/photos/${id}`, { caption }),
  deletePhoto: (id: number) => req('DELETE', `/api/photos/${id}`),
  addLog: (sailId: number, e: Partial<SailLogEntry>) => req<SailLogEntry>('POST', `/api/sails/${sailId}/log`, e),
  updateLog: (id: number, note: string) => req<SailLogEntry>('PATCH', `/api/log/${id}`, { note }),
  deleteLog: (id: number) => req('DELETE', `/api/log/${id}`),
  createCrew: (c: Partial<CrewMember>) => req<CrewMember>('POST', '/api/crew', c),
  updateCrew: (id: number, patch: Partial<CrewMember>) => req<CrewMember>('PATCH', `/api/crew/${id}`, patch),
  deleteCrew: (id: number) => req('DELETE', `/api/crew/${id}`),
};

export const photoUrl = (id: number, thumb = false) => `/api/photos/${id}${thumb ? '/thumb' : ''}`;
