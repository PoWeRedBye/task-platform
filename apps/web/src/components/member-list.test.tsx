import { render, screen, within } from '@testing-library/react';

import { makeMember } from '@test/support/fixtures';

import { MemberList } from './member-list';

const members = [makeMember('u1', 'ann@example.com', true), makeMember('u2', 'bob@example.com')];

describe('MemberList', () => {
  it('lists the members', () => {
    render(<MemberList members={members} />);

    const list = screen.getByRole('list', { name: 'Members' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers removal for everyone but the admin', () => {
    render(<MemberList members={members} onRemove={jest.fn()} />);

    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Remove bob@example.com' })).toBeInTheDocument();
  });
});
