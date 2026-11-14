import type { AppState, InventoryItem, MeterKey, Task } from './types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `שגיאה ${res.status}`);
  return data as T;
}

export const api = {
  state: () => req<AppState>('GET', '/api/state'),
  createTask: (t: Partial<Task>) => req<Task>('POST', '/api/tasks', t),
  updateTask: (id: number, patch: Partial<Task>) => req<Task>('PATCH', `/api/tasks/${id}`, patch),
  deleteTask: (id: number) => req('DELETE', `/api/tasks/${id}`),
  setMeter: (key: MeterKey, value: number) => req('PUT', `/api/meters/${key}`, { value }),
  createItem: (i: Partial<InventoryItem>) => req<InventoryItem>('POST', '/api/inventory', i),
  updateItem: (id: number, patch: Partial<InventoryItem>) => req<InventoryItem>('PATCH', `/api/inventory/${id}`, patch),
  deleteItem: (id: number) => req('DELETE', `/api/inventory/${id}`),
};
