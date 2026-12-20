'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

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

/** The user's tasks: one query, and mutations that update its cache and then refetch it. */
export function useTasks(client: ApiClient, userId: string): UseTasksResult {
  const queryClient = useQueryClient();
  const queryKey = ['tasks', userId];

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => client.listTasks(signal),
  });

  // After every change (success or failure) the list is fetched again, so the board shows what
  // the server has. The cache is also updated right away, so the change shows without waiting.
  // onSettled returns this promise, so a mutation stays pending until the fresh list is in.
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const create = useMutation({
    mutationFn: (input: CreateTaskRequest) => client.createTask(input),
    // The API lists newest first; keep the same order until the fresh list arrives.
    onSuccess: (created) => {
      queryClient.setQueryData<TaskDto[]>(queryKey, (current = []) => [created, ...current]);
    },
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      try {
        await client.deleteTask(id);
      } catch (cause) {
        // 404: someone else already deleted it, so the desired state is reached.
        if (!(cause instanceof ApiError && cause.status === 404)) throw cause;
      }
    },
    onSuccess: (_result, id) => {
      queryClient.setQueryData<TaskDto[]>(queryKey, (current = []) =>
        current.filter((task) => task.id !== id),
      );
    },
    onSettled: refresh,
  });

  const { refetch } = query;
  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);

  let state: LoadState = 'loading';
  if (query.isSuccess) state = 'ready';
  // A reload after an error shows the loading state again.
  else if (query.isError && !query.isFetching) state = 'error';

  let error: string | null = null;
  if (state === 'error') {
    error = query.error instanceof ApiError ? query.error.message : 'Could not load tasks.';
  }

  return {
    tasks: query.data ?? [],
    state,
    error,
    reload,
    createTask: create.mutateAsync,
    deleteTask: remove.mutateAsync,
  };
}
