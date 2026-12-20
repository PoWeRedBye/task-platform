import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SignedOutPanel } from './signed-out-panel';

describe('SignedOutPanel', () => {
  it('offers sign-in and registration', async () => {
    const onSignIn = jest.fn();
    render(<SignedOutPanel notice={null} googleEnabled={false} onSignIn={onSignIn} />);

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(onSignIn.mock.calls).toEqual([['sign-in'], ['sign-up']]);
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('offers Google when it is enabled', async () => {
    const onSignIn = jest.fn();
    render(<SignedOutPanel notice={null} googleEnabled onSignIn={onSignIn} />);

    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(onSignIn).toHaveBeenCalledWith('google');
  });

  it('shows why the user was signed out', () => {
    render(
      <SignedOutPanel
        notice="Your session has expired."
        googleEnabled={false}
        onSignIn={jest.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Your session has expired.');
  });
});
