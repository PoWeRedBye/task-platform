import { render, screen } from '@testing-library/react';

import NotFoundPage from './not-found';

describe('NotFoundPage', () => {
  it('says the page does not exist and links back home', () => {
    render(<NotFoundPage />);

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to your tasks' })).toHaveAttribute('href', '/');
  });
});
