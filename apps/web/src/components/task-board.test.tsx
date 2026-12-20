import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { fakeApiClient, makeTask } from '@test/support/fixtures';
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
      listTasks: jest.fn().mockResolvedValue([makeTask('1', 'First'), makeTask('2', 'Second')]),
    });
    renderWithQuery(<TaskBoard client={client} userId="user-ann" />);

    const list = await screen.findByRole('list', { name: 'Tasks' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'My tasks (2)' })).toBeInTheDocument();
  });

  it('shows a load error and retries', async () => {
    const listTasks = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('Cannot reach the server.', null))
      .mockResolvedValue([makeTask('1', 'Back')]);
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
        .mockResolvedValueOnce([makeTask('1', 'Old')])
        .mockResolvedValue([makeTask('2', 'New'), makeTask('1', 'Old')]),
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
        .mockResolvedValueOnce([makeTask('1', 'Only')])
        .mockResolvedValue([]),
    });
    renderWithQuery(<TaskBoard client={client} userId="user-ann" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete task "Only"' }));

    expect(client.deleteTask).toHaveBeenCalledWith('1');
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
  });
});
