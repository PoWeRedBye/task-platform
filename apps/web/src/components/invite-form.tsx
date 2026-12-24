'use client';

import { SingleFieldForm } from '@/components/single-field-form';
import { checkEmail } from '@/lib/team-input';

interface InviteFormProps {
  onInvite: (email: string) => Promise<unknown>;
}

/** The admin invites someone by email address. */
export function InviteForm({ onInvite }: Readonly<InviteFormProps>) {
  return (
    <SingleFieldForm
      label="Invite by email"
      placeholder="colleague@example.com"
      type="email"
      submitLabel="Invite"
      pendingLabel="Inviting…"
      check={checkEmail}
      onSubmit={onInvite}
      failureMessage="Could not send the invitation."
    />
  );
}
