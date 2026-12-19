import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { TaskDto } from '@task-platform/api-types-generator';

import { type ApiClient, ApiError } from '@/lib/api-client';

import { TaskBoard } from './task-board';

const task = (id: string, title: string): TaskDto => ({
  id,
  title,
  createdAt: '2026-01-01T10:00:00.000Z',
});

function fakeClient(overrides: Partial<ApiClient> = {}): jest.Mocked<ApiClient> {
  return {
    getHealth: jest.fn().mockResolvedValue({ status: 'ok', uptime: 1 }),
    listTasks: jest.fn().mockResolvedValue([]),
    createTask: jest.fn(),
    deleteTask: jest.fn(),
    ...overrides,
  } as jest.Mocked<ApiClient>;
}

describe('TaskBoard', () => {
  it('shows a loading state, then the empty state', async () => {
    render(<TaskBoard client={fakeClient()} />);
    expect(screen.getByText('Loading tasks…')).toBeInTheDocument();
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
  });

  it('lists tasks returned by the API', async () => {
    const client = fakeClient({
      listTasks: jest.fn().mockResolvedValue([task('1', 'First'), task('2', 'Second')]),
    });
    render(<TaskBoard client={client} />);

    const list = await screen.findByRole('list', { name: 'Tasks' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([expect.stringContaining('First'), expect.stringContaining('Second')]);
    expect(screen.getByRole('heading', { name: 'All tasks (2)' })).toBeInTheDocument();
  });

  it('shows an error state and recovers on retry', async () => {
    const listTasks = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('Cannot reach the server. Check your connection.', null))
      .mockResolvedValueOnce([task('1', 'Back online')]);
    render(<TaskBoard client={fakeClient({ listTasks })} />);

    expect(
      await screen.findByText('Cannot reach the server. Check your connection.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Back online')).toBeInTheDocument();
  });

  it('prepends a created task to the list', async () => {
    const client = fakeClient({
      listTasks: jest.fn().mockResolvedValue([task('1', 'Old')]),
      createTask: jest.fn().mockResolvedValue(task('2', 'New')),
    });
    render(<TaskBoard client={client} />);
    await screen.findByText('Old');

    await userEvent.type(screen.getByLabelText('New task'), 'New');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    const items = await screen.findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('New');
    expect(items[1]).toHaveTextContent('Old');
  });

  it('shows the API health state', async () => {
    render(<TaskBoard client={fakeClient()} />);
    expect(screen.getByText('Checking API…')).toBeInTheDocument();
    expect(await screen.findByText('API online')).toBeInTheDocument();
  });

  it('marks the API as unreachable when the health check fails', async () => {
    render(
      <TaskBoard
        client={fakeClient({ getHealth: jest.fn().mockRejectedValue(new Error('down')) })}
      />,
    );
    expect(await screen.findByText('API unreachable')).toBeInTheDocument();
  });

  it('removes a task after a successful delete', async () => {
    const client = fakeClient({
      listTasks: jest.fn().mockResolvedValue([task('1', 'Keep'), task('2', 'Remove')]),
      deleteTask: jest.fn().mockResolvedValue(undefined),
    });
    render(<TaskBoard client={client} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete task "Remove"' }));

    expect(client.deleteTask).toHaveBeenCalledWith('2');
    await waitFor(() => expect(screen.queryByText('Remove')).not.toBeInTheDocument());
    expect(screen.getByText('Keep')).toBeInTheDocument();
  });

  it('treats 404 on delete as already deleted', async () => {
    const client = fakeClient({
      listTasks: jest.fn().mockResolvedValue([task('1', 'Gone')]),
      deleteTask: jest.fn().mockRejectedValue(new ApiError('Task not found', 404)),
    });
    render(<TaskBoard client={client} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete task "Gone"' }));

    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
  });

  it('keeps the task and shows an error when delete fails', async () => {
    const client = fakeClient({
      listTasks: jest.fn().mockResolvedValue([task('1', 'Stays')]),
      deleteTask: jest
        .fn()
        .mockRejectedValue(
          new ApiError('The server had a problem. Please try again shortly.', 503),
        ),
    });
    render(<TaskBoard client={client} />);

    const button = await screen.findByRole('button', { name: 'Delete task "Stays"' });
    await userEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem');
    expect(screen.getByText('Stays')).toBeInTheDocument();
    expect(button).toBeEnabled();
  });
});
