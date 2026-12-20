import { act, renderHook, waitFor } from '@testing-library/react';

import type { TaskDto } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';

import { deferred, fakeApiClient, makeTask } from '@test/support/fixtures';

import { useTasks } from './use-tasks';

async function loaded(client = fakeApiClient()) {
  const hook = renderHook(() => useTasks(client));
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
    const listTasks = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue([makeTask('1', 'A')]);
    const { result } = await loaded(fakeApiClient({ listTasks }));

    act(() => {
      result.current.reload();
    });
    expect(result.current.state).toBe('loading');
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.tasks).toHaveLength(1);
  });

  it('puts a created task first, as the API orders them', async () => {
    const client = fakeApiClient({
      listTasks: jest.fn().mockResolvedValue([makeTask('1', 'Old')]),
      createTask: jest.fn().mockResolvedValue(makeTask('2', 'New')),
    });
    const { result } = await loaded(client);

    await act(async () => {
      await result.current.createTask({ title: 'New' });
    });
    expect(result.current.tasks.map((task) => task.title)).toEqual(['New', 'Old']);
  });

  it('removes a deleted task', async () => {
    const client = fakeApiClient({
      listTasks: jest.fn().mockResolvedValue([makeTask('1', 'A'), makeTask('2', 'B')]),
    });
    const { result } = await loaded(client);

    await act(async () => {
      await result.current.deleteTask('1');
    });
    expect(client.deleteTask).toHaveBeenCalledWith('1');
    expect(result.current.tasks.map((task) => task.id)).toEqual(['2']);
  });

  it('treats 404 on delete as already deleted', async () => {
    const client = fakeApiClient({
      listTasks: jest.fn().mockResolvedValue([makeTask('1', 'A')]),
      deleteTask: jest.fn().mockRejectedValue(new ApiError('Task not found', 404)),
    });
    const { result } = await loaded(client);

    await act(async () => {
      await result.current.deleteTask('1');
    });
    expect(result.current.tasks).toEqual([]);
  });

  it('keeps the task and rethrows other delete errors', async () => {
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
  });

  it('ignores a list answer that arrives after unmount', async () => {
    const answer = deferred<TaskDto[]>();
    const client = fakeApiClient({ listTasks: jest.fn(() => answer.promise) });
    const { result, unmount } = renderHook(() => useTasks(client));

    unmount();
    await act(async () => {
      answer.resolve([]);
      await answer.promise;
    });
    expect(result.current.state).toBe('loading');
  });
});
