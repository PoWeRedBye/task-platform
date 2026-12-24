import { render, screen, within } from '@testing-library/react';

import { makeReceivedInvitation } from '@test/support/fixtures';

import { ReceivedInvitationList } from './received-invitation-list';

describe('ReceivedInvitationList', () => {
  it('lists the invitations', () => {
    render(
      <ReceivedInvitationList
        invitations={[makeReceivedInvitation('i1', 'Alpha'), makeReceivedInvitation('i2', 'Beta')]}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
      />,
    );

    const list = screen.getByRole('list', { name: 'Invitations' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });
});
