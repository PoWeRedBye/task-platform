'use client';

import type { ReactNode } from 'react';

import { EmptyState } from '@/components/empty-state';
import { ErrorPanel } from '@/components/error-panel';
import { LoadMoreButton } from '@/components/load-more-button';
import { LoadingPanel } from '@/components/loading-panel';
import { TaskForm } from '@/components/task-form';
import { TaskList } from '@/components/task-list';
import { useTasks } from '@/hooks/use-tasks';
import type { ApiClient } from '@/lib/api-client';

interface TaskBoardProps {
  /** Client signed in as the current user. */
  client: ApiClient;
  /** Cognito `sub`: the cache key of this user's tasks. */
  userId: string;
}

/** The signed-in user's tasks: create form and list. */
export function TaskBoard({ client, userId }: Readonly<TaskBoardProps>) {
  const {
    tasks,
    state,
    error,
    reload,
    hasMore,
    loadingMore,
    loadMoreError,
    loadMore,
    createTask,
    deleteTask,
  } = useTasks(client, userId);

  let content: ReactNode;
  if (state === 'loading') {
    content = <LoadingPanel label="Loading tasks…" />;
  } else if (state === 'error') {
    content = <ErrorPanel message={error ?? 'Could not load tasks.'} onRetry={reload} />;
  } else if (tasks.length === 0) {
    content = <EmptyState title="No tasks yet" hint="Add your first task above." />;
  } else {
    content = <TaskList tasks={tasks} onDelete={deleteTask} />;
  }
  // The total is known only when every page is loaded.
  const count = state === 'ready' && tasks.length > 0 && !hasMore ? ` (${tasks.length})` : '';

  return (
    <>
      <section className="card">
        <TaskForm onCreate={createTask} />
      </section>
      <section className="card" aria-labelledby="task-list-heading">
        <h2 id="task-list-heading" className="card__title">
          My tasks{count}
        </h2>
        {content}
        {state === 'ready' && hasMore && (
          <LoadMoreButton loading={loadingMore} error={loadMoreError} onLoadMore={loadMore} />
        )}
      </section>
    </>
  );
}
