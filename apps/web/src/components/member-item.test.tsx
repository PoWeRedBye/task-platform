import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { makeMember } from '@test/support/fixtures';

import { MemberItem } from './member-item';

describe('MemberItem', () => {
  it('shows the email and role without a remove button by default', () => {
    render(<MemberItem member={makeMember('u1', 'ann@example.com', true)} />);

    expect(screen.getByText('ann@example.com')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('removes the member by user id', async () => {
    const onRemove = jest.fn().mockResolvedValue(undefined);
    render(<MemberItem member={makeMember('u2', 'bob@example.com')} onRemove={onRemove} />);

    expect(screen.getByText('Member')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove bob@example.com' }));
    expect(onRemove).toHaveBeenCalledWith('u2');
  });
});
