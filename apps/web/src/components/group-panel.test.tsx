import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { fakeIdentityClient, makeGroup, makeInvitation, makeMember } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { GroupPanel } from './group-panel';

const admin = makeMember('user-ann', 'ann@example.com', true);
const bob = makeMember('user-bob', 'bob@example.com');

describe('GroupPanel', () => {
  it('shows the admin the members, the invite form and pending invitations', async () => {
    const client = fakeIdentityClient({
      listMembers: jest.fn().mockResolvedValue([admin, bob]),
      listInvitations: jest.fn().mockResolvedValue([makeInvitation('i1', 'carol@example.com')]),
    });
    renderWithQuery(<GroupPanel client={client} userId="user-ann" group={makeGroup()} />);

    expect(screen.getByRole('heading', { name: 'Platform team' })).toBeInTheDocument();
    expect(screen.getByText('You are the admin')).toBeInTheDocument();
    const members = await screen.findByRole('list', { name: 'Members' });
    expect(within(members).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByLabelText('Invite by email')).toBeInTheDocument();
    expect(await screen.findByText('carol@example.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete group' })).toBeInTheDocument();
  });

  it('shows the empty state when no invitation is pending', async () => {
    renderWithQuery(
      <GroupPanel client={fakeIdentityClient()} userId="user-ann" group={makeGroup()} />,
    );
    expect(await screen.findByText('No pending invitations')).toBeInTheDocument();
  });

  it('shows a member only the members and a leave button', async () => {
    const client = fakeIdentityClient({ listMembers: jest.fn().mockResolvedValue([admin, bob]) });
    renderWithQuery(
      <GroupPanel client={client} userId="user-bob" group={makeGroup({ isAdmin: false })} />,
    );

    expect(await screen.findByRole('list', { name: 'Members' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Invite by email')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Leave group' }));
    expect(client.removeMember).toHaveBeenCalledWith('group-1', 'user-bob');
  });

  it('shows load errors with a retry for members and invitations', async () => {
    const client = fakeIdentityClient({
      listMembers: jest
        .fn()
        .mockRejectedValueOnce(new ApiError('Members failed', 503))
        .mockResolvedValue([admin]),
      listInvitations: jest.fn().mockRejectedValue(new ApiError('Invitations failed', 400)),
    });
    renderWithQuery(<GroupPanel client={client} userId="user-ann" group={makeGroup()} />);

    expect(await screen.findByText('Members failed')).toBeInTheDocument();
    expect(await screen.findByText('Invitations failed')).toBeInTheDocument();
    const [retryMembers] = screen.getAllByRole('button', { name: 'Try again' });
    if (!retryMembers) throw new Error('no retry button');
    await userEvent.click(retryMembers);
    expect(await screen.findByRole('list', { name: 'Members' })).toBeInTheDocument();
  });

  it('shows loading states first', () => {
    renderWithQuery(
      <GroupPanel client={fakeIdentityClient()} userId="user-ann" group={makeGroup()} />,
    );
    expect(screen.getByText('Loading members…')).toBeInTheDocument();
    expect(screen.getByText('Loading invitations…')).toBeInTheDocument();
  });
});
