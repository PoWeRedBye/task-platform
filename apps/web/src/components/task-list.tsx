import type { TaskDto } from '@task-platform/api-types-generator';

import { TaskItem } from '@/components/task-item';
import type { LoadState } from '@/hooks/use-tasks';

interface TaskListProps {
  tasks: TaskDto[];
  state: LoadState;
  error: string | null;
  onRetry: () => void;
  onDelete: (id: string) => Promise<void>;
}

export function TaskList({ tasks, state, error, onRetry, onDelete }: TaskListProps) {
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
        <TaskItem key={task.id} task={task} onDelete={onDelete} />
      ))}
    </ul>
  );
}
