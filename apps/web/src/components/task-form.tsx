'use client';

import {
  createTaskSchema,
  type CreateTaskInput,
  TASK_TITLE_MAX_LENGTH,
} from '@task-platform/shared';
import { type FormEvent, useId, useState } from 'react';

import { ApiError } from '@/lib/api-client';

interface TaskFormProps {
  onCreate: (input: CreateTaskInput) => Promise<unknown>;
}

export function TaskForm({ onCreate }: TaskFormProps) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputId = useId();
  const errorId = `${inputId}-error`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Same schema as the API, so client and server agree on what is valid.
    const parsed = createTaskSchema.safeParse({ title });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid title');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate(parsed.data);
      setTitle('');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not create the task.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="task-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <label htmlFor={inputId} className="task-form__label">
        New task
      </label>
      <div className="task-form__row">
        <input
          id={inputId}
          className="task-form__input"
          type="text"
          value={title}
          maxLength={TASK_TITLE_MAX_LENGTH + 1}
          placeholder="What needs to be done?"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          disabled={submitting}
          onChange={(event) => {
            setTitle(event.target.value);
            if (error) setError(null);
          }}
        />
        <button className="button" type="submit" disabled={submitting}>
          {submitting ? 'Adding…' : 'Add task'}
        </button>
      </div>
      {error && (
        <p id={errorId} className="task-form__error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
