import type { SignInMode } from '@/lib/auth';

interface SignedOutPanelProps {
  notice: string | null;
  googleEnabled: boolean;
  onSignIn: (mode: SignInMode) => void;
}

export function SignedOutPanel({ notice, googleEnabled, onSignIn }: Readonly<SignedOutPanelProps>) {
  return (
    <section className="card welcome" aria-labelledby="welcome-heading">
      <h2 id="welcome-heading" className="card__title">
        Your personal task list
      </h2>
      {notice ? (
        <p className="welcome__notice" role="status">
          {notice}
        </p>
      ) : null}
      <p>Sign in to see and manage your tasks. Only you can see and delete them.</p>
      <div className="welcome__actions">
        <button
          type="button"
          className="button"
          onClick={() => {
            onSignIn('sign-in');
          }}
        >
          Sign in
        </button>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => {
            onSignIn('sign-up');
          }}
        >
          Create account
        </button>
        {googleEnabled ? (
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              onSignIn('google');
            }}
          >
            Continue with Google
          </button>
        ) : null}
      </div>
    </section>
  );
}
