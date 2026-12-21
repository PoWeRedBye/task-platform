'use client';

import type { InfiniteData } from '@tanstack/react-query';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { CreateTaskRequest, TaskDto } from '@task-platform/api-types-generator';

import type { ApiClient, TaskPage } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';

type LoadState = 'loading' | 'ready' | 'error';
type TaskPages = InfiniteData<TaskPage, string | null>;

interface UseTasksResult {
  tasks: TaskDto[];
  state: LoadState;
  error: string | null;
  reload: () => void;
  /** True while older tasks exist on the server that are not loaded yet. */
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  loadMore: () => void;
  createTask: (input: CreateTaskRequest) => Promise<TaskDto>;
  deleteTask: (id: string) => Promise<void>;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/**
 * The user's tasks, page by page (newest first): one infinite query, and mutations that update
 * its cache and then refetch it.
 */
export function useTasks(client: ApiClient, userId: string): UseTasksResult {
  const queryClient = useQueryClient();
  const queryKey = ['tasks', userId];

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => client.listTasks(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  // After every change (success or failure) the loaded pages are fetched again, so the board
  // shows what the server has. The cache is also updated right away, so the change shows without
  // waiting. onSettled returns this promise, so a mutation stays pending until the fresh list is in.
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const create = useMutation({
    mutationFn: (input: CreateTaskRequest) => client.createTask(input),
    // The API lists newest first: the new task goes to the top of the first page.
    onSuccess: (created) => {
      queryClient.setQueryData<TaskPages>(queryKey, (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page, index) =>
                index === 0 ? { ...page, tasks: [created, ...page.tasks] } : page,
              ),
            }
          : current,
      );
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
      queryClient.setQueryData<TaskPages>(queryKey, (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                tasks: page.tasks.filter((task) => task.id !== id),
              })),
            }
          : current,
      );
    },
    onSettled: refresh,
  });

  const { refetch, fetchNextPage, isFetchingNextPage } = query;
  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);
  const loadMore = useCallback(() => {
    // A second press while a page is loading must not cancel and restart that request.
    if (!isFetchingNextPage) void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage, isFetchingNextPage]);

  // Loaded tasks stay on screen when a later page or a refetch fails.
  let state: LoadState = 'loading';
  if (query.data) state = 'ready';
  // A reload after an error shows the loading state again.
  else if (query.isError && !query.isFetching) state = 'error';

  return {
    tasks: query.data?.pages.flatMap((page) => page.tasks) ?? [],
    state,
    error: state === 'error' ? errorMessage(query.error, 'Could not load tasks.') : null,
    reload,
    hasMore: query.hasNextPage,
    loadingMore: isFetchingNextPage,
    loadMoreError: query.isFetchNextPageError
      ? errorMessage(query.error, 'Could not load more tasks.')
      : null,
    loadMore,
    createTask: create.mutateAsync,
    deleteTask: remove.mutateAsync,
  };
}
