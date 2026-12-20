'use client';

import { TaskForm } from '@/components/task-form';
import { TaskList } from '@/components/task-list';
import { useTasks } from '@/hooks/use-tasks';
import type { ApiClient } from '@/lib/api-client';

/** The signed-in user's tasks: create form and list. */
export function TaskBoard({ client }: { client: ApiClient }) {
  const { tasks, state, error, reload, createTask, deleteTask } = useTasks(client);

  return (
    <>
      <section className="card">
        <TaskForm onCreate={createTask} />
      </section>
      <section className="card" aria-labelledby="task-list-heading">
        <h2 id="task-list-heading" className="card__title">
          My tasks{state === 'ready' && tasks.length > 0 ? ` (${tasks.length})` : ''}
        </h2>
        <TaskList
          tasks={tasks}
          state={state}
          error={error}
          onRetry={reload}
          onDelete={deleteTask}
        />
      </section>
    </>
  );
}
