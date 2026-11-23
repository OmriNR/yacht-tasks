import type { AppState, InventoryItem, MeterKey, Task } from './types';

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
  createItem: (i: Partial<InventoryItem>) => req<InventoryItem>('POST', '/api/inventory', i),
  updateItem: (id: number, patch: Partial<InventoryItem>) => req<InventoryItem>('PATCH', `/api/inventory/${id}`, patch),
  deleteItem: (id: number) => req('DELETE', `/api/inventory/${id}`),
};
