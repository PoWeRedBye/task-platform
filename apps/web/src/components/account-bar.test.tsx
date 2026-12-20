import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AccountBar } from './account-bar';

describe('AccountBar', () => {
  it('shows the email and signs out', async () => {
    const onSignOut = jest.fn();
    render(<AccountBar email="ann@example.com" onSignOut={onSignOut} />);

    expect(screen.getByLabelText('Account')).toHaveTextContent('ann@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('falls back to a generic label without an email', () => {
    render(<AccountBar email={null} onSignOut={jest.fn()} />);
    expect(screen.getByLabelText('Account')).toHaveTextContent('Signed in');
  });
});
