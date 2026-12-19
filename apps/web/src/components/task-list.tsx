import type { TaskDto } from '@task-platform/shared';

import type { LoadState } from '@/hooks/use-tasks';

interface TaskListProps {
  tasks: TaskDto[];
  state: LoadState;
  error: string | null;
  onRetry: () => void;
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function TaskList({ tasks, state, error, onRetry }: TaskListProps) {
  if (state === 'loading') {
    return (
      <div className="panel panel--muted" aria-busy="true" role="status">
        Loading tasks…
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="panel panel--error" role="alert">
        <p>{error ?? 'Could not load tasks.'}</p>
        <button className="button button--secondary" type="button" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }

  if (tasks.length === 0) {
    return (
      <div className="panel panel--muted">
        <p className="empty__title">No tasks yet</p>
        <p>Add your first task above.</p>
      </div>
    );
  }

  return (
    <ul className="task-list" aria-label="Tasks">
      {tasks.map((task) => (
        <li key={task.id} className="task-list__item">
          <span className="task-list__title">{task.title}</span>
          <time className="task-list__date" dateTime={task.createdAt}>
            {dateFormatter.format(new Date(task.createdAt))}
          </time>
        </li>
      ))}
    </ul>
  );
}
