import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { makeReceivedInvitation } from '@test/support/fixtures';

import { ReceivedInvitationItem } from './received-invitation-item';

describe('ReceivedInvitationItem', () => {
  it('shows the group and who invited, and joins or declines by id', async () => {
    const onAccept = jest.fn().mockResolvedValue(undefined);
    const onDecline = jest.fn().mockResolvedValue(undefined);
    render(
      <ReceivedInvitationItem
        invitation={makeReceivedInvitation('i1', 'Alpha')}
        onAccept={onAccept}
        onDecline={onDecline}
      />,
    );

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Invited by boss@example.com')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Join Alpha' }));
    await userEvent.click(screen.getByRole('button', { name: 'Decline the invitation to Alpha' }));
    expect(onAccept).toHaveBeenCalledWith('i1');
    expect(onDecline).toHaveBeenCalledWith('i1');
  });
});
