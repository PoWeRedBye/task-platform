import { render, screen } from '@testing-library/react';

import { LoadingPanel } from './loading-panel';

describe('LoadingPanel', () => {
  it('announces a busy status with the label', () => {
    render(<LoadingPanel label="Loading tasks…" />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading tasks…');
    expect(status).toHaveAttribute('aria-busy', 'true');
  });
});
