'use client';

import type { SubmitEvent } from 'react';
import { useId, useState } from 'react';

import { useAuthAction } from '@/hooks/use-auth-action';
import { AuthError, signUp } from '@/lib/auth';
import { readAuthConfig } from '@/lib/auth-config';

/** Same minimum as the user pool policy; cognito-local does not enforce it, so the form does. */
const PASSWORD_MIN_LENGTH = 12;

interface SignUpFormProps {
  /** The account was created: continue with the code sent to `email`. */
  onSignedUp: (email: string) => void;
  onSignIn: () => void;
}

async function createAccount({ email, password }: { email: string; password: string }) {
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new AuthError(`Use at least ${String(PASSWORD_MIN_LENGTH)} characters for the password.`);
  }
  const config = readAuthConfig();
  if (!config) throw new AuthError('Sign-up is not configured.');
  await signUp(config, email, password);
}

export function SignUpForm({ onSignedUp, onSignIn }: Readonly<SignUpFormProps>) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signUpAction = useAuthAction(createAccount);
  const id = useId();

  // Never rejects: useAuthAction catches the failure and keeps it for rendering.
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = await signUpAction.run({ email: email.trim(), password });
    if (outcome === 'done') onSignedUp(email.trim());
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} aria-label="Create account">
      <label htmlFor={`${id}-email`}>Email</label>
      <input
        id={`${id}-email`}
        className="auth-form__input"
        type="email"
        autoComplete="username"
        required
        value={email}
        disabled={signUpAction.pending}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      <label htmlFor={`${id}-password`}>Password</label>
      <input
        id={`${id}-password`}
        className="auth-form__input"
        type="password"
        autoComplete="new-password"
        required
        aria-describedby={`${id}-password-hint`}
        value={password}
        disabled={signUpAction.pending}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <p id={`${id}-password-hint`} className="auth-form__hint">
        At least {PASSWORD_MIN_LENGTH} characters.
      </p>
      {signUpAction.error && (
        <p className="auth-form__error" role="alert">
          {signUpAction.error.message}
        </p>
      )}
      <div className="auth-form__actions">
        <button className="button" type="submit" disabled={signUpAction.pending}>
          {signUpAction.pending ? 'Creating account…' : 'Create account'}
        </button>
        <button className="button button--secondary" type="button" onClick={onSignIn}>
          I have an account
        </button>
      </div>
    </form>
  );
}
