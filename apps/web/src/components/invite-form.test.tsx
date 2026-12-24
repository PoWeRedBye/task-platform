import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { InviteForm } from './invite-form';

describe('InviteForm', () => {
  it('invites a lower-cased address and clears the field', async () => {
    const onInvite = jest.fn().mockResolvedValue(undefined);
    render(<InviteForm onInvite={onInvite} />);

    await userEvent.type(screen.getByLabelText('Invite by email'), 'Bob@Example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }));

    expect(onInvite).toHaveBeenCalledWith('bob@example.com');
    expect(screen.getByLabelText('Invite by email')).toHaveValue('');
  });

  it('rejects an invalid address and shows server conflicts', async () => {
    const onInvite = jest
      .fn()
      .mockRejectedValue(new ApiError('This email address is already invited', 409));
    render(<InviteForm onInvite={onInvite} />);
    const input = screen.getByLabelText('Invite by email');

    await userEvent.type(input, 'bob');
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address');
    expect(onInvite).not.toHaveBeenCalled();

    await userEvent.type(input, '@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already invited');
  });
});
