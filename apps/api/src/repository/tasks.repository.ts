import type { NewTask, Task, TaskPageQuery } from '../interfaces/index.js';

/**
 * Persistence port for tasks. TasksService depends on this abstract class
 * (also used as the DI token) instead of Prisma, which keeps business logic
 * testable without a database and the ORM swappable.
 *
 * Every operation is scoped to one owner: a task of another user is never listed and never
 * deleted, it behaves exactly like a task that does not exist.
 */
export abstract class TasksRepository {
  /**
   * Returns at most `query.limit` tasks of `ownerId`, newest first (by creation time, then id),
   * starting after `query.after` when it is set.
   */
  abstract findPage(ownerId: string, query: TaskPageQuery): Promise<Task[]>;
  abstract create(task: NewTask): Promise<Task>;
  /** Deletes a task of `ownerId`. Resolves false when that owner has no task with this id. */
  abstract delete(ownerId: string, id: string): Promise<boolean>;
}
