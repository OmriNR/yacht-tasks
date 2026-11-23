import { useCallback, useEffect, useState } from 'react';
import { StoreProvider } from './store';
import type { Task } from './types';
import Header from './components/Header';
import Board from './components/Board';
import ListView from './components/ListView';
import Maintenance from './components/Maintenance';
import Inventory from './components/Inventory';
import Reports from './components/Reports';
import TaskDrawer from './components/TaskDrawer';
import { Icon } from './components/Icon';

export type Tab = 'board' | 'list' | 'maint' | 'inv' | 'reports';
export const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'board', label: 'לוח', icon: 'board' },
  { key: 'list', label: 'כל המשימות', icon: 'list' },
  { key: 'maint', label: 'תחזוקה', icon: 'repeat' },
  { key: 'inv', label: 'מלאי', icon: 'box' },
  { key: 'reports', label: 'דוחות', icon: 'chart' },
];

/** Location lives in the URL hash (#board, #board/t12, #maint/new) so the phone's back button works. */
function parseHash(): { tab: Tab; task: number | 'new' | null } {
  const [tab, sub] = location.hash.replace(/^#\/?/, '').split('/');
  const t = (TABS.some((x) => x.key === tab) ? tab : 'board') as Tab;
  const task = sub === 'new' ? 'new' : sub?.startsWith('t') ? Number(sub.slice(1)) || null : null;
  return { tab: t, task };
}

/** True when the open drawer added a history entry, so closing it can simply go back. */
let pushedDrawer = false;

export default function App() {
  const [route, setRoute] = useState(parseHash);
  const [preset, setPreset] = useState<Partial<Task> | undefined>();

  useEffect(() => {
    const on = () => {
      const r = parseHash();
      if (r.task == null) pushedDrawer = false;
      setRoute(r);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const openTask = useCallback((id: number | 'new', p?: Partial<Task>) => {
    setPreset(p);
    const { tab, task } = parseHash();
    const hash = `#${tab}/${id === 'new' ? 'new' : `t${id}`}`;
    if (task != null) location.replace(hash);
    else {
      pushedDrawer = true;
      location.hash = hash;
    }
  }, []);

  const closeTask = useCallback(() => {
    const { tab } = parseHash();
    if (pushedDrawer) {
      pushedDrawer = false;
      history.back();
    } else {
      location.replace(`#${tab}`);
    }
  }, []);

  const setTab = (tab: Tab) => {
    location.hash = `#${tab}`;
  };

  return (
    <StoreProvider onOpenTask={openTask} onCloseTask={closeTask}>
      {(state, error) => {
        if (!state) {
          return (
            <div className="splash">
              {error ? <><b>אין חיבור לשרת</b><span>{error}</span></> : <span>טוען…</span>}
            </div>
          );
        }
        return (
          <div className="app">
            <Header tab={route.tab} setTab={setTab} />
            <main className="main">
              {route.tab === 'board' && <Board />}
              {route.tab === 'list' && <ListView />}
              {route.tab === 'maint' && <Maintenance />}
              {route.tab === 'inv' && <Inventory />}
              {route.tab === 'reports' && <Reports />}
            </main>
            {route.tab !== 'inv' && route.tab !== 'reports' && (
              <button className="fab" onClick={() => openTask('new', route.tab === 'maint' ? { rec_every: 1, rec_unit: 'years', type: 'תחזוקה', priority: 3 } : undefined)} aria-label="משימה חדשה">
                <Icon name="plus" />
              </button>
            )}
            <nav className="bottom-nav">
              {TABS.map((t) => (
                <button key={t.key} className={route.tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
                  <Icon name={t.icon} />
                  <span>{t.label}</span>
                </button>
              ))}
            </nav>
            {route.task != null && <TaskDrawer key={String(route.task)} id={route.task} preset={preset} />}
          </div>
        );
      }}
    </StoreProvider>
  );
}
