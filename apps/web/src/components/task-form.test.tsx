import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TASK_TITLE_MAX_LENGTH } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';

import { deferred } from '@test/support/fixtures';

import { TaskForm } from './task-form';

describe('TaskForm', () => {
  it('submits a trimmed title and clears the input', async () => {
    const onCreate = jest.fn().mockResolvedValue(undefined);
    render(<TaskForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('New task'), '  Buy milk  ');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(onCreate).toHaveBeenCalledWith({ title: 'Buy milk' });
    expect(screen.getByLabelText('New task')).toHaveValue('');
  });

  it('blocks empty and whitespace-only titles client-side', async () => {
    const onCreate = jest.fn();
    render(<TaskForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('New task'), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Title must not be empty');
    expect(screen.getByLabelText('New task')).toHaveAttribute('aria-invalid', 'true');
  });

  it('blocks titles longer than the API limit', async () => {
    const onCreate = jest.fn();
    render(<TaskForm onCreate={onCreate} />);

    const input = screen.getByLabelText('New task');
    await userEvent.click(input);
    await userEvent.paste('x'.repeat(TASK_TITLE_MAX_LENGTH + 1));
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(`at most ${TASK_TITLE_MAX_LENGTH}`);
  });

  it('shows API errors and keeps the typed title', async () => {
    const onCreate = jest.fn().mockRejectedValue(new ApiError('The server had a problem.', 503));
    render(<TaskForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('New task'), 'Keep me');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem.');
    expect(screen.getByLabelText('New task')).toHaveValue('Keep me');
  });

  it('uses a generic message for unexpected errors and clears it when typing', async () => {
    const onCreate = jest.fn().mockRejectedValue(new Error('boom'));
    render(<TaskForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('New task'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not create the task.');

    await userEvent.type(screen.getByLabelText('New task'), 'y');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('disables the form while submitting', async () => {
    const pending = deferred();
    const onCreate = jest.fn(() => pending.promise);
    render(<TaskForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('New task'), 'Slow');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled();
    expect(screen.getByLabelText('New task')).toBeDisabled();
    pending.resolve();
    expect(await screen.findByRole('button', { name: 'Add task' })).toBeEnabled();
  });

  it('sends one request for rapid repeated submits, before the button is disabled', async () => {
    const pending = deferred();
    const onCreate = jest.fn(() => pending.promise);
    render(<TaskForm onCreate={onCreate} />);
    await userEvent.type(screen.getByLabelText('New task'), 'Once');
    const button = screen.getByRole('button', { name: 'Add task' });

    // All clicks land before React re-renders the disabled button.
    act(() => {
      for (let click = 0; click < 5; click += 1) button.click();
    });

    expect(onCreate).toHaveBeenCalledTimes(1);
    pending.resolve();
    expect(await screen.findByRole('button', { name: 'Add task' })).toBeEnabled();
  });

  it('accepts the next task once the previous one is saved', async () => {
    const onCreate = jest.fn().mockResolvedValue(undefined);
    render(<TaskForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('New task'), 'First');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
    await userEvent.type(screen.getByLabelText('New task'), 'Second');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(onCreate.mock.calls).toEqual([[{ title: 'First' }], [{ title: 'Second' }]]);
  });
});
