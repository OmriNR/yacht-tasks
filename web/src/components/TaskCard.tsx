import { useStore } from '../store';
import { Task, PRIORITY_LABEL, CURRENCY } from '../types';
import { dueInfo, formatDate, isRecurring, recurrenceLabel } from '../logic';
import { api } from '../api';
import { Icon } from './Icon';

export function PriorityBadge({ p }: { p: number }) {
  return <span className={`prio prio-${p}`}>{PRIORITY_LABEL[p]}</span>;
}

export function DueBadge({ task }: { task: Task }) {
  const { state } = useStore();
  const d = dueInfo(task, state.meters);
  if (d.state === 'none') return null;
  return <span className={`due due-${d.state}`}><Icon name={d.state === 'overdue' ? 'alert' : 'calendar'} size={13} />{d.label}</span>;
}

export function SubProgress({ subs }: { subs: Task[] }) {
  if (!subs.length) return null;
  const done = subs.filter((s) => s.status === 'done').length;
  return (
    <span className="subprog" title="תתי-משימות">
      <Icon name="sub" size={13} />
      {done}/{subs.length}
      <i style={{ ['--p' as string]: `${(done / subs.length) * 100}%` }} />
    </span>
  );
}

export default function TaskCard({ task, subs, draggable }: { task: Task; subs: Task[]; draggable?: boolean }) {
  const { openTask, run } = useStore();
  const openSubs = subs.some((s) => s.status !== 'done');
  const next = task.status === 'new' ? 'in_progress' : task.status === 'in_progress' ? 'done' : null;

  return (
    <article
      className={`card prio-edge-${task.priority} ${task.status === 'done' ? 'is-done' : ''}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/task', String(task.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => openTask(task.id)}
    >
      <div className="card-top">
        <h4>{task.title}</h4>
        {next && !(next === 'done' && openSubs) && (
          <button
            className={`quick ${next}`}
            title={next === 'done' ? 'סמן כהושלם' : 'התחל'}
            aria-label={next === 'done' ? 'סמן כהושלם' : 'התחל'}
            onClick={(e) => {
              e.stopPropagation();
              run(() => api.updateTask(task.id, { status: next }), next === 'done' ? 'כל הכבוד! המשימה הושלמה' : undefined);
            }}
          >
            <Icon name={next === 'done' ? 'check' : 'play'} size={14} />
          </button>
        )}
      </div>
      <div className="card-meta">
        <PriorityBadge p={task.priority} />
        <span className="tag">{task.area}</span>
        <span className="tag ghost">{task.type}</span>
        {isRecurring(task) && <span className="tag rec" title={recurrenceLabel(task)}><Icon name="repeat" size={12} /></span>}
        <SubProgress subs={subs} />
        {task.status === 'done'
          ? task.completed_at && <span className="muted small">{formatDate(task.completed_at)}</span>
          : <DueBadge task={task} />}
        {task.cost != null && <span className="muted small">{CURRENCY}{task.cost.toLocaleString()}</span>}
      </div>
    </article>
  );
}
