import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { fakeApiClient, makeTask, page } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { TaskBoard } from './task-board';

describe('TaskBoard', () => {
  it('shows a loading state, then the empty state', async () => {
    renderWithQuery(<TaskBoard client={fakeApiClient()} userId="user-ann" />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading tasks…');
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My tasks' })).toBeInTheDocument();
  });

  it('lists the tasks with their count', async () => {
    const client = fakeApiClient({
      listTasks: jest
        .fn()
        .mockResolvedValue(page([makeTask('1', 'First'), makeTask('2', 'Second')])),
    });
    renderWithQuery(<TaskBoard client={client} userId="user-ann" />);

    const list = await screen.findByRole('list', { name: 'Tasks' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'My tasks (2)' })).toBeInTheDocument();
  });

  it('offers older tasks page by page and shows the count once all are loaded', async () => {
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce(page([makeTask('2', 'Newer')], 'cursor-1'))
      .mockResolvedValueOnce(page([makeTask('1', 'Older')]));
    renderWithQuery(<TaskBoard client={fakeApiClient({ listTasks })} userId="user-ann" />);

    expect(await screen.findByText('Newer')).toBeInTheDocument();
    // More tasks exist, so the total is not known yet.
    expect(screen.getByRole('heading', { name: 'My tasks' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Older')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My tasks (2)' })).toBeInTheDocument();
  });

  it('shows a load error and retries', async () => {
    const listTasks = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('Cannot reach the server.', null))
      .mockResolvedValue(page([makeTask('1', 'Back')]));
    renderWithQuery(<TaskBoard client={fakeApiClient({ listTasks })} userId="user-ann" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Back')).toBeInTheDocument();
  });

  it('adds a created task to the top of the list', async () => {
    const client = fakeApiClient({
      // The second list is the refetch after the create.
      listTasks: jest
        .fn()
        .mockResolvedValueOnce(page([makeTask('1', 'Old')]))
        .mockResolvedValue(page([makeTask('2', 'New'), makeTask('1', 'Old')])),
      createTask: jest.fn().mockResolvedValue(makeTask('2', 'New')),
    });
    renderWithQuery(<TaskBoard client={client} userId="user-ann" />);
    await screen.findByText('Old');

    await userEvent.type(screen.getByLabelText('New task'), 'New');
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));

    expect(client.createTask).toHaveBeenCalledWith({ title: 'New' });
    await waitFor(() => {
      expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('New');
    });
  });

  it('removes a deleted task and shows the empty state', async () => {
    const client = fakeApiClient({
      listTasks: jest
        .fn()
        .mockResolvedValueOnce(page([makeTask('1', 'Only')]))
        .mockResolvedValue(page([])),
    });
    renderWithQuery(<TaskBoard client={client} userId="user-ann" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete task "Only"' }));

    expect(client.deleteTask).toHaveBeenCalledWith('1');
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
  });
});
