'use client';

import { useCallback, useEffect, useState } from 'react';

import type { CreateTaskRequest, TaskDto } from '@task-platform/api-types-generator';

import type { ApiClient } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';

type LoadState = 'loading' | 'ready' | 'error';

interface UseTasksResult {
  tasks: TaskDto[];
  state: LoadState;
  error: string | null;
  reload: () => void;
  createTask: (input: CreateTaskRequest) => Promise<TaskDto>;
  deleteTask: (id: string) => Promise<void>;
}

export function useTasks(client: ApiClient): UseTasksResult {
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    client
      .listTasks(controller.signal)
      .then((loaded) => {
        // A late answer for a client that was replaced or unmounted.
        if (controller.signal.aborted) return;
        setTasks(loaded);
        setState('ready');
        setError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof ApiError ? cause.message : 'Could not load tasks.');
        setState('error');
      });
    return () => {
      controller.abort();
    };
  }, [client, reloadKey]);

  const reload = useCallback(() => {
    setState('loading');
    setReloadKey((key) => key + 1);
  }, []);

  const createTask = useCallback(
    async (input: CreateTaskRequest) => {
      const created = await client.createTask(input);
      // The API lists newest first; keep the same order without refetching.
      setTasks((current) => [created, ...current]);
      return created;
    },
    [client],
  );

  const deleteTask = useCallback(
    async (id: string) => {
      try {
        await client.deleteTask(id);
      } catch (cause) {
        // 404: someone else already deleted it, so the desired state is reached.
        if (!(cause instanceof ApiError && cause.status === 404)) throw cause;
      }
      setTasks((current) => current.filter((task) => task.id !== id));
    },
    [client],
  );

  return { tasks, state, error, reload, createTask, deleteTask };
}
