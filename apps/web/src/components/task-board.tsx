'use client';

import { HealthIndicator } from '@/components/health-indicator';
import { TaskForm } from '@/components/task-form';
import { TaskList } from '@/components/task-list';
import { useHealth } from '@/hooks/use-health';
import { useTasks } from '@/hooks/use-tasks';
import { type ApiClient, apiClient } from '@/lib/api-client';

export function TaskBoard({ client = apiClient }: { client?: ApiClient }) {
  const health = useHealth(client);
  const { tasks, state, error, reload, createTask, deleteTask } = useTasks(client);

  return (
    <main className="page">
      <header className="page__header">
        <h1>Tasks</h1>
        <HealthIndicator state={health} />
      </header>
      <section className="card">
        <TaskForm onCreate={createTask} />
      </section>
      <section className="card" aria-labelledby="task-list-heading">
        <h2 id="task-list-heading" className="card__title">
          All tasks{state === 'ready' && tasks.length > 0 ? ` (${tasks.length})` : ''}
        </h2>
        <TaskList
          tasks={tasks}
          state={state}
          error={error}
          onRetry={reload}
          onDelete={deleteTask}
        />
      </section>
    </main>
  );
}
