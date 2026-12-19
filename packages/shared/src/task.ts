import { z } from 'zod';

export const TASK_TITLE_MAX_LENGTH = 200;

/**
 * Request contract for POST /tasks. Shared by the API (request validation)
 * and the web app (form validation) so both enforce identical rules.
 * `trim()` runs before the length checks, so whitespace-only titles are rejected.
 */
export const createTaskSchema = z.object({
  title: z
    .string({ error: 'Title must be a string' })
    .trim()
    .min(1, { error: 'Title must not be empty' })
    .max(TASK_TITLE_MAX_LENGTH, {
      error: `Title must be at most ${TASK_TITLE_MAX_LENGTH} characters`,
    }),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;

/** Task as returned by the API. Dates are ISO-8601 strings on the wire. */
export interface TaskDto {
  id: string;
  title: string;
  createdAt: string;
}
