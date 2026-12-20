import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ErrorPanel } from './error-panel';

describe('ErrorPanel', () => {
  it('announces the message without a retry button by default', () => {
    render(<ErrorPanel message="Something broke" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something broke');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers a retry when a handler is given', async () => {
    const onRetry = jest.fn();
    render(<ErrorPanel message="Something broke" onRetry={onRetry} />);

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
