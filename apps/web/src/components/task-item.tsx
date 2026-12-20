'use client';

import { useRef, useState } from 'react';

import type { TaskDto } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

interface TaskItemProps {
  task: TaskDto;
  onDelete: (id: string) => Promise<void>;
}

export function TaskItem({ task, onDelete }: Readonly<TaskItemProps>) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set synchronously, before React re-renders the disabled button (see TaskForm).
  const inFlight = useRef(false);

  // Async handler: it catches its own errors, so the returned promise never rejects.
  async function handleDelete() {
    if (inFlight.current) return;
    inFlight.current = true;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(task.id);
      // On success the item is removed from the list and unmounts.
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not delete the task.');
      inFlight.current = false;
      setDeleting(false);
    }
  }

  return (
    <li className="task-list__item" aria-busy={deleting || undefined}>
      <div className="task-list__main">
        <span className="task-list__title">{task.title}</span>
        <time className="task-list__date" dateTime={task.createdAt}>
          {dateFormatter.format(new Date(task.createdAt))}
        </time>
        {error && (
          <p className="task-list__error" role="alert">
            {error}
          </p>
        )}
      </div>
      <button
        className="button button--danger"
        type="button"
        disabled={deleting}
        aria-label={`Delete task "${task.title}"`}
        onClick={handleDelete}
      >
        {deleting ? 'Deleting…' : 'Delete'}
      </button>
    </li>
  );
}
