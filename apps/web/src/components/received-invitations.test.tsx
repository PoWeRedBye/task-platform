import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { fakeIdentityClient, makeReceivedInvitation } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { ReceivedInvitations } from './received-invitations';

describe('ReceivedInvitations', () => {
  it('shows loading, then the empty state', async () => {
    renderWithQuery(<ReceivedInvitations client={fakeIdentityClient()} userId="user-ann" />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading invitations…');
    expect(await screen.findByText('No invitations')).toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    const client = fakeIdentityClient({
      listReceivedInvitations: jest
        .fn()
        .mockRejectedValueOnce(new ApiError('Cannot reach the server.', null))
        .mockResolvedValue([]),
    });
    renderWithQuery(<ReceivedInvitations client={client} userId="user-ann" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No invitations')).toBeInTheDocument();
  });

  it('declines an invitation', async () => {
    const client = fakeIdentityClient({
      listReceivedInvitations: jest
        .fn()
        .mockResolvedValueOnce([makeReceivedInvitation('i1', 'Alpha')])
        .mockResolvedValue([]),
    });
    renderWithQuery(<ReceivedInvitations client={client} userId="user-ann" />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Decline the invitation to Alpha' }),
    );

    expect(client.declineInvitation).toHaveBeenCalledWith('i1');
    await waitFor(() => {
      expect(screen.getByText('No invitations')).toBeInTheDocument();
    });
  });
});
