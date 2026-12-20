import { render, screen } from '@testing-library/react';

import { EmptyState } from './empty-state';

describe('EmptyState', () => {
  it('shows the title and the hint', () => {
    render(<EmptyState title="No tasks yet" hint="Add your first task above." />);

    expect(screen.getByText('No tasks yet')).toHaveClass('empty__title');
    expect(screen.getByText('Add your first task above.')).toBeInTheDocument();
  });
});
