import { render, screen } from '@testing-library/react';

import AuthCallbackPage from './page';

jest.mock('@/components/auth-callback', () => ({ AuthCallback: () => <p>auth callback</p> }));

describe('AuthCallbackPage', () => {
  it('renders the sign-in callback', () => {
    render(<AuthCallbackPage />);
    expect(screen.getByText('auth callback')).toBeInTheDocument();
  });
});
