'use client';

import type { SubmitEvent } from 'react';
import { useId, useState } from 'react';

import { useAuthAction } from '@/hooks/use-auth-action';
import { AuthError } from '@/lib/auth';

interface SignInFormProps {
  onSignIn: (email: string, password: string) => Promise<void>;
  /** The account exists but is not confirmed yet: continue with the code for `email`. */
  onNeedsConfirmation: (email: string) => void;
  onCreateAccount: () => void;
}

export function SignInForm({
  onSignIn,
  onNeedsConfirmation,
  onCreateAccount,
}: Readonly<SignInFormProps>) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signIn = useAuthAction((credentials: { email: string; password: string }) =>
    onSignIn(credentials.email, credentials.password),
  );
  const id = useId();

  // Never rejects: useAuthAction catches the failure and keeps it for rendering.
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await signIn.run({ email: email.trim(), password });
    if (outcome instanceof AuthError && outcome.reason === 'not-confirmed') {
      onNeedsConfirmation(email.trim());
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} aria-label="Sign in">
      <label htmlFor={`${id}-email`}>Email</label>
      <input
        id={`${id}-email`}
        className="auth-form__input"
        type="email"
        autoComplete="username"
        required
        value={email}
        disabled={signIn.pending}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      <label htmlFor={`${id}-password`}>Password</label>
      <input
        id={`${id}-password`}
        className="auth-form__input"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        disabled={signIn.pending}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      {signIn.error && (
        <p className="auth-form__error" role="alert">
          {signIn.error.message}
        </p>
      )}
      <div className="auth-form__actions">
        <button className="button" type="submit" disabled={signIn.pending}>
          {signIn.pending ? 'Signing in…' : 'Sign in'}
        </button>
        <button className="button button--secondary" type="button" onClick={onCreateAccount}>
          Create account
        </button>
      </div>
    </form>
  );
}
