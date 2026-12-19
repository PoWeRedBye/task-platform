'use client';

import { type FormEvent, useId, useState } from 'react';

import { type CreateTaskRequest, TASK_TITLE_MAX_LENGTH } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';
import { checkTaskTitle } from '@/lib/task-title';

interface TaskFormProps {
  onCreate: (input: CreateTaskRequest) => Promise<unknown>;
}

export function TaskForm({ onCreate }: TaskFormProps) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputId = useId();
  const errorId = `${inputId}-error`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Mirrors the API rules for instant feedback; the API still validates.
    const checked = checkTaskTitle(title);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ title: checked.title });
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
