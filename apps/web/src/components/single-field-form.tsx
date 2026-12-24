'use client';

import type { HTMLInputTypeAttribute, SubmitEvent } from 'react';
import { useId, useRef, useState } from 'react';

import { ApiError } from '@/lib/api-client';

type Check = { ok: true; value: string } | { ok: false; error: string };

interface SingleFieldFormProps {
  label: string;
  placeholder: string;
  submitLabel: string;
  pendingLabel: string;
  type?: HTMLInputTypeAttribute;
  /** Lets one character more than the server allows through, so the check can say so. */
  maxLength?: number;
  /** Mirrors the server's rules for instant feedback; the server still validates. */
  check: (raw: string) => Check;
  onSubmit: (value: string) => Promise<unknown>;
  /** Shown when the request fails without a message from the server. */
  failureMessage: string;
}

/** One input and a submit button; the field clears after a successful request. */
export function SingleFieldForm({
  label,
  placeholder,
  submitLabel,
  pendingLabel,
  type = 'text',
  maxLength,
  check,
  onSubmit,
  failureMessage,
}: Readonly<SingleFieldFormProps>) {
  const [value, setValue] = useState('');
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
    const checked = check(value);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(checked.value);
      setValue('');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : failureMessage);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={handleSubmit} noValidate>
      <label htmlFor={inputId} className="inline-form__label">
        {label}
      </label>
      <div className="inline-form__row">
        <input
          id={inputId}
          className="inline-form__input"
          type={type}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          disabled={submitting}
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError(null);
          }}
        />
        <button className="button" type="submit" disabled={submitting}>
          {submitting ? pendingLabel : submitLabel}
        </button>
      </div>
      {error && (
        <p id={errorId} className="inline-form__error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
