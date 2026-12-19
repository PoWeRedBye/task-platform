'use client';

import type { CreateTaskInput, TaskDto } from '@task-platform/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiError, type ApiClient } from '@/lib/api-client';

export type LoadState = 'loading' | 'ready' | 'error';

export interface UseTasksResult {
  tasks: TaskDto[];
  state: LoadState;
  error: string | null;
  reload: () => void;
  createTask: (input: CreateTaskInput) => Promise<TaskDto>;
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
    async (input: CreateTaskInput) => {
      const created = await client.createTask(input);
      // The API lists newest first; keep the same order without refetching.
      setTasks((current) => [created, ...current]);
      return created;
    },
    [client],
  );

  return { tasks, state, error, reload, createTask };
}
