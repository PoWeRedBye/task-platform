import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { makeInvitation } from '@test/support/fixtures';

import { PendingInvitationItem } from './pending-invitation-item';

describe('PendingInvitationItem', () => {
  it('shows the address and revokes by invitation id', async () => {
    const onRevoke = jest.fn().mockResolvedValue(undefined);
    render(
      <PendingInvitationItem
        invitation={makeInvitation('i1', 'carol@example.com')}
        onRevoke={onRevoke}
      />,
    );

    expect(screen.getByText('carol@example.com')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Revoke the invitation of carol@example.com' }),
    );
    expect(onRevoke).toHaveBeenCalledWith('i1');
  });
});
