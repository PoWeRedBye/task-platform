interface AccountBarProps {
  email: string | null;
  onSignOut: () => void;
}

export function AccountBar({ email, onSignOut }: Readonly<AccountBarProps>) {
  return (
    <section className="card account" aria-label="Account">
      <span className="account__email">{email ?? 'Signed in'}</span>
      <button type="button" className="button button--secondary" onClick={onSignOut}>
        Sign out
      </button>
    </section>
  );
}
