import { useCallback, useEffect, useState } from 'react';
import { StoreProvider } from './store';
import type { Task } from './types';
import Header from './components/Header';
import Board from './components/Board';
import ListView from './components/ListView';
import Maintenance from './components/Maintenance';
import Inventory from './components/Inventory';
import Reports from './components/Reports';
import Sails from './components/Sails';
import Faults from './components/Faults';
import { AutoLogger } from './autolog';
import { todayIso } from './logic';
import SailDrawer from './components/SailDrawer';
import TaskDrawer from './components/TaskDrawer';
import { Icon } from './components/Icon';

export type Tab = 'board' | 'list' | 'maint' | 'faults' | 'sails' | 'inv' | 'reports';
export const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'board', label: 'לוח', icon: 'board' },
  { key: 'list', label: 'כל המשימות', icon: 'list' },
  { key: 'maint', label: 'תחזוקה', icon: 'repeat' },
  { key: 'faults', label: 'תקלות', icon: 'alert' },
  { key: 'sails', label: 'הפלגות', icon: 'sail' },
  { key: 'inv', label: 'מלאי', icon: 'box' },
  { key: 'reports', label: 'דוחות', icon: 'chart' },
];

/**
 * Location lives in the URL hash so the phone's back button works:
 * #board, #board/t12 (task), #maint/new (new task), #sails/v3 (sail), #sails/vnew (new sail),
 * #sails/vnew5 (new leg in voyage 5).
 */
function parseHash(): { tab: Tab; task: number | 'new' | null; sail: number | 'new' | null; voyage?: number } {
  const [tab, sub = ''] = location.hash.replace(/^#\/?/, '').split('/');
  const t = (TABS.some((x) => x.key === tab) ? tab : 'board') as Tab;
  const task = sub === 'new' ? 'new' : sub.startsWith('t') ? Number(sub.slice(1)) || null : null;
  const sail = sub.startsWith('vnew') ? 'new' : sub.startsWith('v') ? Number(sub.slice(1)) || null : null;
  const voyage = sail === 'new' ? Number(sub.slice(4)) || undefined : undefined;
  return { tab: t, task, sail, voyage };
}

/** How many drawers were opened by pushing a history entry, so closing one can simply go back. */
let pushedDrawers = 0;

/** Open a drawer. Task-to-task moves replace the entry; anything else (e.g. a task from a sail) stacks on top. */
function openDrawer(sub: string, kind: 'task' | 'sail') {
  const cur = parseHash();
  const hash = `#${cur.tab}/${sub}`;
  const sameKind = kind === 'task' ? cur.task != null : cur.sail != null;
  if (sameKind) location.replace(hash);
  else {
    pushedDrawers++;
    location.hash = hash;
  }
}

function closeDrawer() {
  if (pushedDrawers > 0) {
    pushedDrawers--;
    history.back();
  } else {
    location.replace(`#${parseHash().tab}`);
  }
}

export default function App() {
  const [route, setRoute] = useState(parseHash);
  const [preset, setPreset] = useState<Partial<Task> | undefined>();

  useEffect(() => {
    const on = () => {
      const r = parseHash();
      if (r.task == null && r.sail == null) pushedDrawers = 0;
      setRoute(r);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const openTask = useCallback((id: number | 'new', p?: Partial<Task>) => {
    setPreset(p);
    openDrawer(id === 'new' ? 'new' : `t${id}`, 'task');
  }, []);
  const openSail = useCallback((id: number | 'new', voyageId?: number) =>
    openDrawer(id === 'new' ? `vnew${voyageId ?? ''}` : `v${id}`, 'sail'), []);
  /** After a new sail is saved, show it in place of the "new" form without adding a history entry. */
  const showSavedSail = useCallback((id: number) => location.replace(`#${parseHash().tab}/v${id}`), []);

  const setTab = (tab: Tab) => {
    location.hash = `#${tab}`;
  };

  return (
    <StoreProvider onOpenTask={openTask} onCloseTask={closeDrawer} onOpenSail={openSail} onCloseSail={closeDrawer}>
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
              {route.tab === 'faults' && <Faults />}
              {route.tab === 'sails' && <Sails />}
              {route.tab === 'inv' && <Inventory />}
              {route.tab === 'reports' && <Reports />}
            </main>
            {route.tab !== 'inv' && route.tab !== 'reports' && (
              <button className="fab" aria-label={route.tab === 'sails' ? 'הפלגה חדשה' : route.tab === 'faults' ? 'תקלה חדשה' : 'משימה חדשה'}
                onClick={() => route.tab === 'sails' ? openSail('new')
                  : openTask('new', route.tab === 'maint' ? { rec_every: 1, rec_unit: 'years', type: 'תחזוקה', priority: 3 }
                    : route.tab === 'faults' ? { type: 'תקלה', priority: 2, fault_date: todayIso() } : undefined)}>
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
            <AutoLogger />
            {route.sail != null && (
              <SailDrawer key={`${route.sail}-${route.voyage ?? ''}`} id={route.sail} voyageId={route.voyage} onSaved={showSavedSail} />
            )}
            {route.task != null && <TaskDrawer key={String(route.task)} id={route.task} preset={preset} />}
          </div>
        );
      }}
    </StoreProvider>
  );
}
