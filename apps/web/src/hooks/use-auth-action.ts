'use client';

import { useMutation } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import { AuthError } from '@/lib/auth';

/** How a run ended: done, ignored (another run was in flight) or the failure. */
type AuthActionOutcome = 'done' | 'ignored' | AuthError;

interface UseAuthActionResult<TInput> {
  /** Runs the action once; a call while one is running is ignored. Never rejects. */
  run: (input: TInput) => Promise<AuthActionOutcome>;
  pending: boolean;
  /** Why the last run failed, safe to show; null after a success or a reset. */
  error: AuthError | null;
  reset: () => void;
}

/**
 * A sign-in, sign-up or confirmation request as a mutation: pending while it runs, its failure
 * as an AuthError, repeated submits ignored (a ref is set before React re-renders the disabled
 * button, so a double click or a second Enter sends nothing).
 */
export function useAuthAction<TInput>(
  action: (input: TInput) => Promise<unknown>,
): UseAuthActionResult<TInput> {
  const inFlight = useRef(false);
  const mutation = useMutation({ mutationFn: action });
  const { mutateAsync, reset } = mutation;

  const run = useCallback(
    async (input: TInput): Promise<AuthActionOutcome> => {
      if (inFlight.current) return 'ignored';
      inFlight.current = true;
      try {
        await mutateAsync(input);
        return 'done';
      } catch (cause) {
        // Also kept in mutation.error, for rendering.
        return toAuthError(cause);
      } finally {
        inFlight.current = false;
      }
    },
    [mutateAsync],
  );

  return {
    run,
    pending: mutation.isPending,
    error: mutation.error === null ? null : toAuthError(mutation.error),
    reset,
  };
}

function toAuthError(cause: unknown): AuthError {
  return cause instanceof AuthError
    ? cause
    : new AuthError('Something went wrong. Please try again.');
}
