import { act, renderHook, waitFor } from '@testing-library/react';

import type { TaskDto } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';

import { deferred, fakeApiClient, makeTask } from '@test/support/fixtures';
import { queryWrapper } from '@test/support/query';

import { useTasks } from './use-tasks';

async function loaded(client = fakeApiClient()) {
  const hook = renderHook(() => useTasks(client, 'user-ann'), { wrapper: queryWrapper() });
  await waitFor(() => {
    expect(hook.result.current.state).not.toBe('loading');
  });
  return hook;
}

describe('useTasks', () => {
  it('loads the tasks', async () => {
    const client = fakeApiClient({ listTasks: jest.fn().mockResolvedValue([makeTask('1', 'A')]) });
    const { result } = await loaded(client);

    expect(result.current.state).toBe('ready');
    expect(result.current.tasks).toEqual([makeTask('1', 'A')]);
    expect(result.current.error).toBeNull();
  });

  it.each([
    ['an ApiError', new ApiError('Cannot reach the server.', null), 'Cannot reach the server.'],
    ['an unexpected error', new Error('boom'), 'Could not load tasks.'],
  ])('reports %s as a load error', async (_case, cause, message) => {
    const client = fakeApiClient({ listTasks: jest.fn().mockRejectedValue(cause) });
    const { result } = await loaded(client);

    expect(result.current.state).toBe('error');
    expect(result.current.error).toBe(message);
  });

  it('reloads after an error', async () => {
    const reply = deferred<TaskDto[]>();
    const listTasks = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockReturnValueOnce(reply.promise);
    const { result } = await loaded(fakeApiClient({ listTasks }));

    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.state).toBe('loading');
    });
    reply.resolve([makeTask('1', 'A')]);
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.tasks).toHaveLength(1);
  });

  it('shows a created task first at once, then the fresh list from the server', async () => {
    const reply = deferred<TaskDto[]>();
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce([makeTask('1', 'Old')])
      // The refetch after the change; it also brings a task added in another tab.
      .mockReturnValueOnce(reply.promise);
    const client = fakeApiClient({
      listTasks,
      createTask: jest.fn().mockResolvedValue(makeTask('2', 'New')),
    });
    const { result } = await loaded(client);

    let created = Promise.resolve(makeTask('0', 'placeholder'));
    act(() => {
      created = result.current.createTask({ title: 'New' });
    });
    await waitFor(() => {
      expect(result.current.tasks.map((task) => task.title)).toEqual(['New', 'Old']);
    });
    expect(listTasks).toHaveBeenCalledTimes(2);

    reply.resolve([makeTask('3', 'Other tab'), makeTask('2', 'New'), makeTask('1', 'Old')]);
    // The create settles only once the fresh list is in, so its pending state covers the refetch.
    await act(async () => {
      await expect(created).resolves.toEqual(makeTask('2', 'New'));
    });
    await waitFor(() => {
      expect(result.current.tasks.map((task) => task.title)).toEqual(['Other tab', 'New', 'Old']);
    });
  });

  it('removes a deleted task at once and refetches the list', async () => {
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce([makeTask('1', 'A'), makeTask('2', 'B')])
      .mockResolvedValue([makeTask('2', 'B')]);
    const client = fakeApiClient({ listTasks });
    const { result } = await loaded(client);

    await act(async () => {
      await result.current.deleteTask('1');
    });
    expect(client.deleteTask).toHaveBeenCalledWith('1');
    await waitFor(() => {
      expect(result.current.tasks.map((task) => task.id)).toEqual(['2']);
    });
    await waitFor(() => {
      expect(listTasks).toHaveBeenCalledTimes(2);
    });
  });

  it('treats 404 on delete as already deleted', async () => {
    const client = fakeApiClient({
      listTasks: jest
        .fn()
        .mockResolvedValueOnce([makeTask('1', 'A')])
        .mockResolvedValue([]),
      deleteTask: jest.fn().mockRejectedValue(new ApiError('Task not found', 404)),
    });
    const { result } = await loaded(client);

    await act(async () => {
      await result.current.deleteTask('1');
    });
    await waitFor(() => {
      expect(result.current.tasks).toEqual([]);
    });
  });

  it('keeps the task, rethrows other delete errors and still refetches', async () => {
    const failure = new ApiError('The server had a problem.', 503);
    const client = fakeApiClient({
      listTasks: jest.fn().mockResolvedValue([makeTask('1', 'A')]),
      deleteTask: jest.fn().mockRejectedValue(failure),
    });
    const { result } = await loaded(client);

    await act(async () => {
      await expect(result.current.deleteTask('1')).rejects.toBe(failure);
    });
    expect(result.current.tasks).toHaveLength(1);
    await waitFor(() => {
      expect(client.listTasks).toHaveBeenCalledTimes(2);
    });
  });

  it('refetches after a failed create too', async () => {
    const client = fakeApiClient({
      createTask: jest.fn().mockRejectedValue(new ApiError('Title is too long', 400)),
    });
    const { result } = await loaded(client);

    await act(async () => {
      await expect(result.current.createTask({ title: 'x' })).rejects.toThrow('Title is too long');
    });
    await waitFor(() => {
      expect(client.listTasks).toHaveBeenCalledTimes(2);
    });
    expect(result.current.tasks).toEqual([]);
  });

  it('ignores a list answer that arrives after unmount', async () => {
    const answer = deferred<TaskDto[]>();
    const client = fakeApiClient({ listTasks: jest.fn(() => answer.promise) });
    const { result, unmount } = renderHook(() => useTasks(client, 'user-ann'), {
      wrapper: queryWrapper(),
    });

    unmount();
    await act(async () => {
      answer.resolve([]);
      await answer.promise;
    });
    expect(result.current.state).toBe('loading');
  });
});
