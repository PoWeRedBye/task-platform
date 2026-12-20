'use client';

import type { SubmitEvent } from 'react';
import { useId, useRef, useState } from 'react';

import type { CreateTaskRequest } from '@task-platform/api-types-generator';
import { TASK_TITLE_MAX_LENGTH } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';
import { checkTaskTitle } from '@/lib/task-title';

interface TaskFormProps {
  onCreate: (input: CreateTaskRequest) => Promise<unknown>;
}

export function TaskForm({ onCreate }: Readonly<TaskFormProps>) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Set synchronously, before React re-renders the disabled button: a second click or Enter in
  // the same moment must not send the request again.
  const inFlight = useRef(false);
  const inputId = useId();
  const errorId = `${inputId}-error`;

  // Async handler: it catches its own errors, so the returned promise never rejects.
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    // Mirrors the API rules for instant feedback; the API still validates.
    const checked = checkTaskTitle(title);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ title: checked.title });
      setTitle('');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not create the task.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form className="task-form" onSubmit={handleSubmit} noValidate>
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
