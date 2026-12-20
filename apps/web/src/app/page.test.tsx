import { render, screen } from '@testing-library/react';

import HomePage from './page';

jest.mock('@/components/app-shell', () => ({ AppShell: () => <p>app shell</p> }));

describe('HomePage', () => {
  it('renders the app shell', () => {
    render(<HomePage />);
    expect(screen.getByText('app shell')).toBeInTheDocument();
  });
});
