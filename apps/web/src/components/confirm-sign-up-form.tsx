'use client';

import type { SubmitEvent } from 'react';
import { useId, useState } from 'react';

import { useAuthAction } from '@/hooks/use-auth-action';
import { AuthError, confirmSignUp } from '@/lib/auth';
import { readAuthConfig } from '@/lib/auth-config';

interface ConfirmSignUpFormProps {
  email: string;
  onConfirmed: () => void;
  onSignIn: () => void;
}

async function confirm({ email, code }: { email: string; code: string }) {
  const config = readAuthConfig();
  if (!config) throw new AuthError('Sign-up is not configured.');
  await confirmSignUp(config, email, code);
}

export function ConfirmSignUpForm({
  email,
  onConfirmed,
  onSignIn,
}: Readonly<ConfirmSignUpFormProps>) {
  const [code, setCode] = useState('');
  const confirmAction = useAuthAction(confirm);
  const id = useId();

  // Never rejects: useAuthAction catches the failure and keeps it for rendering.
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await confirmAction.run({ email, code: code.trim() });
    if (outcome === 'done') onConfirmed();
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} aria-label="Confirm account">
      <p>
        Enter the code sent to <strong>{email}</strong>. Locally no email is sent:{' '}
        <code>make auth-codes</code> shows the codes cognito-local issued.
      </p>
      <label htmlFor={`${id}-code`}>Confirmation code</label>
      <input
        id={`${id}-code`}
        className="auth-form__input"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        value={code}
        disabled={confirmAction.pending}
        onChange={(event) => {
          setCode(event.target.value);
        }}
      />
      {confirmAction.error && (
        <p className="auth-form__error" role="alert">
          {confirmAction.error.message}
        </p>
      )}
      <div className="auth-form__actions">
        <button className="button" type="submit" disabled={confirmAction.pending}>
          {confirmAction.pending ? 'Confirming…' : 'Confirm'}
        </button>
        <button className="button button--secondary" type="button" onClick={onSignIn}>
          Back to sign in
        </button>
      </div>
    </form>
  );
}
