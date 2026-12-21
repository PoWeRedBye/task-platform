import { act, renderHook, waitFor } from '@testing-library/react';

import type { TaskPage } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';

import { deferred, fakeApiClient, makeTask, page } from '@test/support/fixtures';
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
    const client = fakeApiClient({
      listTasks: jest.fn().mockResolvedValue(page([makeTask('1', 'A')])),
    });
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
    const reply = deferred<TaskPage>();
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
    reply.resolve(page([makeTask('1', 'A')]));
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.tasks).toHaveLength(1);
  });

  it('shows a created task first at once, then the fresh list from the server', async () => {
    const reply = deferred<TaskPage>();
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce(page([makeTask('1', 'Old')]))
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

    reply.resolve(page([makeTask('3', 'Other tab'), makeTask('2', 'New'), makeTask('1', 'Old')]));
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
      .mockResolvedValueOnce(page([makeTask('1', 'A'), makeTask('2', 'B')]))
      .mockResolvedValue(page([makeTask('2', 'B')]));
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
        .mockResolvedValueOnce(page([makeTask('1', 'A')]))
        .mockResolvedValue(page([])),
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
      listTasks: jest.fn().mockResolvedValue(page([makeTask('1', 'A')])),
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

  it('has no more pages when the first page has no cursor', async () => {
    const { result } = await loaded();
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);
  });

  it('loads the next page with the cursor of the previous one and appends it', async () => {
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce(page([makeTask('3', 'C'), makeTask('2', 'B')], 'cursor-1'))
      .mockResolvedValueOnce(page([makeTask('1', 'A')]));
    const { result } = await loaded(fakeApiClient({ listTasks }));
    expect(result.current.hasMore).toBe(true);
    expect(listTasks).toHaveBeenLastCalledWith(null, expect.any(AbortSignal));

    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => {
      expect(result.current.tasks.map((task) => task.id)).toEqual(['3', '2', '1']);
    });
    expect(listTasks).toHaveBeenLastCalledWith('cursor-1', expect.any(AbortSignal));
    expect(result.current.hasMore).toBe(false);
  });

  it('sends one request however often more is asked for while a page loads', async () => {
    const next = deferred<TaskPage>();
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce(page([makeTask('2', 'B')], 'cursor-1'))
      .mockReturnValueOnce(next.promise);
    const { result } = await loaded(fakeApiClient({ listTasks }));

    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => {
      expect(result.current.loadingMore).toBe(true);
    });
    act(() => {
      result.current.loadMore();
      result.current.loadMore();
    });
    next.resolve(page([makeTask('1', 'A')]));
    await waitFor(() => {
      expect(result.current.loadingMore).toBe(false);
    });
    expect(listTasks).toHaveBeenCalledTimes(2);
    expect(result.current.tasks).toHaveLength(2);
  });

  it('keeps the loaded tasks and reports the error when the next page fails', async () => {
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce(page([makeTask('2', 'B')], 'cursor-1'))
      .mockRejectedValueOnce(new ApiError('Cannot reach the server.', null));
    const { result } = await loaded(fakeApiClient({ listTasks }));

    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => {
      expect(result.current.loadMoreError).toBe('Cannot reach the server.');
    });
    expect(result.current.state).toBe('ready');
    expect(result.current.tasks.map((task) => task.id)).toEqual(['2']);
    expect(result.current.hasMore).toBe(true);
  });

  it('removes a deleted task from whichever page holds it', async () => {
    const listTasks = jest
      .fn()
      .mockResolvedValueOnce(page([makeTask('2', 'B')], 'cursor-1'))
      .mockResolvedValueOnce(page([makeTask('1', 'A')]))
      .mockReturnValue(new Promise(() => undefined));
    const client = fakeApiClient({ listTasks });
    const { result } = await loaded(client);
    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(2);
    });

    act(() => {
      void result.current.deleteTask('1');
    });
    await waitFor(() => {
      expect(result.current.tasks.map((task) => task.id)).toEqual(['2']);
    });
  });

  it('ignores a list answer that arrives after unmount', async () => {
    const answer = deferred<TaskPage>();
    const client = fakeApiClient({ listTasks: jest.fn(() => answer.promise) });
    const { result, unmount } = renderHook(() => useTasks(client, 'user-ann'), {
      wrapper: queryWrapper(),
    });

    unmount();
    await act(async () => {
      answer.resolve(page([]));
      await answer.promise;
    });
    expect(result.current.state).toBe('loading');
  });
});
