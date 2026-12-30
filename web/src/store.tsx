import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, AuthError } from './api';
import Login from './components/Login';
import { buildVoyages, Voyage } from './sails';
import type { AppState, Task } from './types';

interface Store {
  state: AppState;
  /** Run a mutation, show errors as a toast, then refresh data from the server. */
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | undefined>;
  toast: (msg: string, kind?: 'ok' | 'error') => void;
  openTask: (id: number | 'new', preset?: Partial<Task>) => void;
  closeTask: () => void;
  openSail: (id: number | 'new', voyageId?: number) => void;
  closeSail: () => void;
  areas: string[];
  /** Voyages with their legs, latest first */
  voyages: Voyage[];
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

interface Toast { id: number; msg: string; kind: 'ok' | 'error' }

export function StoreProvider({ children, onOpenTask, onCloseTask, onOpenSail, onCloseSail }: {
  children: (state: AppState | null, error: string | null) => ReactNode;
  onOpenTask: (id: number | 'new', preset?: Partial<Task>) => void;
  onCloseTask: () => void;
  onOpenSail: (id: number | 'new', voyageId?: number) => void;
  onCloseSail: () => void;
}) {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [locked, setLocked] = useState(false);

  const reload = useCallback(async () => {
    try {
      setState(await api.state());
      setError(null);
      setLocked(false);
    } catch (e) {
      if (e instanceof AuthError) setLocked(true);
      else {
        setError((e as Error).message);
        setLocked(false);
      }
    }
  }, []);

  useEffect(() => {
    reload();
    // Pick up changes made on another device when coming back to the app
    const onFocus = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [reload]);

  const toast = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 4500 : 2500);
  }, []);

  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string) => {
    try {
      const r = await fn();
      if (okMsg) toast(okMsg);
      await reload();
      return r;
    } catch (e) {
      if (!(e instanceof AuthError)) toast((e as Error).message, 'error');
      await reload();
      return undefined;
    }
  }, [reload, toast]);

  const areas = useMemo(() => {
    const s = new Set<string>();
    state?.tasks.forEach((t) => s.add(t.area));
    state?.inventory.forEach((i) => s.add(i.area));
    return [...s].filter(Boolean).sort((a, b) => a.localeCompare(b, 'he'));
  }, [state]);

  const voyages = useMemo(() => (state ? buildVoyages(state.voyages, state.sails) : []), [state]);

  const value = useMemo<Store | null>(() => state && ({
    state, run, toast, areas, voyages, openTask: onOpenTask, closeTask: onCloseTask, openSail: onOpenSail, closeSail: onCloseSail,
  }), [state, run, toast, areas, voyages, onOpenTask, onCloseTask, onOpenSail, onCloseSail]);

  if (locked) return <Login onDone={reload} />;

  return (
    <>
      {value ? <Ctx.Provider value={value}>{children(state, error)}</Ctx.Provider> : children(null, error)}
      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}
      </div>
    </>
  );
}
