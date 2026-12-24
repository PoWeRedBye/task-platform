import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import {
  fakeIdentityClient,
  makeGroup,
  makeProfile,
  makeReceivedInvitation,
} from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { TeamPanel } from './team-panel';

describe('TeamPanel', () => {
  it('offers to create a group and shows received invitations when in none', async () => {
    const client = fakeIdentityClient({
      listReceivedInvitations: jest.fn().mockResolvedValue([makeReceivedInvitation('i1', 'Alpha')]),
    });
    renderWithQuery(<TeamPanel client={client} userId="user-ann" />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading your team…');
    expect(await screen.findByLabelText('Create a group')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Join Alpha' })).toBeInTheDocument();
  });

  it('switches to the group after creating it', async () => {
    const group = makeGroup();
    const client = fakeIdentityClient({ createGroup: jest.fn().mockResolvedValue(group) });
    renderWithQuery(<TeamPanel client={client} userId="user-ann" />);
    client.getProfile.mockResolvedValue(makeProfile(group));

    await userEvent.type(await screen.findByLabelText('Create a group'), 'Platform team');
    await userEvent.click(screen.getByRole('button', { name: 'Create group' }));

    expect(await screen.findByRole('heading', { name: 'Platform team' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Create a group')).not.toBeInTheDocument();
  });

  it('joins a group from an invitation', async () => {
    const group = makeGroup({ name: 'Alpha', isAdmin: false });
    const client = fakeIdentityClient({
      listReceivedInvitations: jest.fn().mockResolvedValue([makeReceivedInvitation('i1', 'Alpha')]),
      acceptInvitation: jest.fn().mockResolvedValue(group),
    });
    renderWithQuery(<TeamPanel client={client} userId="user-ann" />);
    client.getProfile.mockResolvedValue(makeProfile(group));

    await userEvent.click(await screen.findByRole('button', { name: 'Join Alpha' }));

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leave group' })).toBeInTheDocument();
  });

  it('shows a load error with a retry', async () => {
    const client = fakeIdentityClient({
      getProfile: jest
        .fn()
        .mockRejectedValueOnce(new ApiError('Cannot reach the server.', null))
        .mockResolvedValue(makeProfile()),
    });
    renderWithQuery(<TeamPanel client={client} userId="user-ann" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Create a group')).toBeInTheDocument();
  });

  it('returns to the no-group view after deleting the group', async () => {
    const client = fakeIdentityClient({
      getProfile: jest.fn().mockResolvedValue(makeProfile(makeGroup())),
    });
    renderWithQuery(<TeamPanel client={client} userId="user-ann" />);
    await screen.findByRole('heading', { name: 'Platform team' });
    client.getProfile.mockResolvedValue(makeProfile());

    await userEvent.click(screen.getByRole('button', { name: 'Delete group' }));

    expect(client.deleteGroup).toHaveBeenCalledWith('group-1');
    expect(await screen.findByLabelText('Create a group')).toBeInTheDocument();
  });
});
