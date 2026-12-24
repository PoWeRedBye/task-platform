'use client';

import { useRef, useState } from 'react';

import { ApiError } from '@/lib/api-client';

interface ActionButtonProps {
  label: string;
  pendingLabel: string;
  /** Accessible name when the label alone is ambiguous in a list ("Remove a@example.com"). */
  ariaLabel?: string;
  variant?: 'primary' | 'secondary' | 'danger';
  onAction: () => Promise<unknown>;
  /** Shown when the request fails without a message from the server. */
  failureMessage: string;
}

const VARIANT_CLASS = {
  primary: 'button',
  secondary: 'button button--secondary',
  danger: 'button button--danger',
} as const;

/**
 * A button that sends one request: disabled with a pending label while it runs, ignores repeated
 * clicks, and shows the error next to itself. After success it stays disabled, because the item
 * it acts on goes away.
 */
export function ActionButton({
  label,
  pendingLabel,
  ariaLabel,
  variant = 'secondary',
  onAction,
  failureMessage,
}: Readonly<ActionButtonProps>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set synchronously, before React re-renders the disabled button.
  const inFlight = useRef(false);

  // Async handler: it catches its own errors, so the returned promise never rejects.
  async function handleClick() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await onAction();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : failureMessage);
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <span className="action">
      <button
        className={VARIANT_CLASS[variant]}
        type="button"
        disabled={pending}
        aria-label={ariaLabel}
        onClick={handleClick}
      >
        {pending ? pendingLabel : label}
      </button>
      {error && (
        <span className="action__error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
