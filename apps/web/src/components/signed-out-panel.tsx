'use client';

import { useState } from 'react';

import { ConfirmSignUpForm } from '@/components/confirm-sign-up-form';
import { SignInForm } from '@/components/sign-in-form';
import { SignUpForm } from '@/components/sign-up-form';

type Step = { name: 'sign-in' } | { name: 'sign-up' } | { name: 'confirm'; email: string };

interface SignedOutPanelProps {
  /** Why the user is signed out, e.g. an expired session. */
  notice: string | null;
  onSignIn: (email: string, password: string) => Promise<void>;
}

/** Welcome card with the sign-in, sign-up or confirmation form. */
export function SignedOutPanel({ notice, onSignIn }: Readonly<SignedOutPanelProps>) {
  const [step, setStep] = useState<Step>({ name: 'sign-in' });
  const [confirmed, setConfirmed] = useState(false);

  const showSignIn = () => {
    setStep({ name: 'sign-in' });
  };
  const showConfirm = (email: string) => {
    setStep({ name: 'confirm', email });
  };

  let form;
  if (step.name === 'sign-up') {
    form = <SignUpForm onSignedUp={showConfirm} onSignIn={showSignIn} />;
  } else if (step.name === 'confirm') {
    form = (
      <ConfirmSignUpForm
        email={step.email}
        onConfirmed={() => {
          setConfirmed(true);
          showSignIn();
        }}
        onSignIn={showSignIn}
      />
    );
  } else {
    form = (
      <SignInForm
        onSignIn={onSignIn}
        onNeedsConfirmation={showConfirm}
        onCreateAccount={() => {
          setConfirmed(false);
          setStep({ name: 'sign-up' });
        }}
      />
    );
  }

  return (
    <section className="card welcome" aria-labelledby="welcome-heading">
      <h2 id="welcome-heading" className="card__title">
        Your personal task list
      </h2>
      {notice && !confirmed ? (
        <p className="welcome__notice" role="status">
          {notice}
        </p>
      ) : null}
      {confirmed && step.name === 'sign-in' ? (
        <p className="welcome__success" role="status">
          Your account is confirmed. Sign in to continue.
        </p>
      ) : null}
      <p>Only you can see and delete your tasks.</p>
      {form}
    </section>
  );
}
