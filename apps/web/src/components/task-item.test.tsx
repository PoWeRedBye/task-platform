import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { deferred, makeTask } from '@test/support/fixtures';

import { TaskItem } from './task-item';

function renderItem(onDelete: (id: string) => Promise<void>) {
  render(
    <ul>
      <TaskItem task={makeTask('1', 'Buy milk')} onDelete={onDelete} />
    </ul>,
  );
  return screen.getByRole('button', { name: 'Delete task "Buy milk"' });
}

describe('TaskItem', () => {
  it('shows the title and the creation time', () => {
    renderItem(jest.fn());

    expect(screen.getByText('Buy milk')).toBeInTheDocument();
    expect(screen.getByRole('listitem').querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-01-01T10:00:00.000Z',
    );
  });

  it('is busy while the delete is in flight', async () => {
    const pending = deferred();
    const button = renderItem(() => pending.promise);

    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Deleting…');
    expect(screen.getByRole('listitem')).toHaveAttribute('aria-busy', 'true');
    pending.resolve();
  });

  it('sends one delete for rapid repeated clicks, before the button is disabled', () => {
    const onDelete = jest.fn(() => deferred().promise);
    const button = renderItem(onDelete);

    // All clicks land before React re-renders the disabled button.
    act(() => {
      for (let click = 0; click < 5; click += 1) button.click();
    });

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
  });

  it.each([
    ['the API message', new ApiError('Task not found', 404), 'Task not found'],
    ['a generic message', new Error('boom'), 'Could not delete the task.'],
  ])('shows %s when the delete fails and allows a retry', async (_case, cause, message) => {
    const button = renderItem(jest.fn().mockRejectedValue(cause));

    await userEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent('Delete');
  });
});
