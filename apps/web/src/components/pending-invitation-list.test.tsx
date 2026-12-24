import { render, screen, within } from '@testing-library/react';

import { makeInvitation } from '@test/support/fixtures';

import { PendingInvitationList } from './pending-invitation-list';

describe('PendingInvitationList', () => {
  it('lists the invitations', () => {
    render(
      <PendingInvitationList
        invitations={[makeInvitation('i1', 'a@example.com'), makeInvitation('i2', 'b@example.com')]}
        onRevoke={jest.fn()}
      />,
    );

    const list = screen.getByRole('list', { name: 'Pending invitations' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });
});
