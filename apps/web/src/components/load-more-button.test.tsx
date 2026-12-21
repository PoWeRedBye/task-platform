import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LoadMoreButton } from './load-more-button';

describe('LoadMoreButton', () => {
  it('loads more when pressed', async () => {
    const onLoadMore = jest.fn();
    render(<LoadMoreButton loading={false} error={null} onLoadMore={onLoadMore} />);

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(onLoadMore).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is disabled and says so while a page loads', () => {
    render(<LoadMoreButton loading error={null} onLoadMore={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Loading…' })).toBeDisabled();
  });

  it('shows why the last attempt failed and can be pressed again', () => {
    render(<LoadMoreButton loading={false} error="Server down" onLoadMore={jest.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Server down');
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();
  });
});
