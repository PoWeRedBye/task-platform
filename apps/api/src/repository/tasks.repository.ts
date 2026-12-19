import type { NewTask, Task } from '../interfaces/task.interface.js';

/**
 * Persistence port for tasks. TasksService depends on this abstract class
 * (also used as the DI token) instead of Prisma, which keeps business logic
 * testable without a database and the ORM swappable.
 */
export abstract class TasksRepository {
  /** Returns at most `limit` tasks, newest first. */
  abstract findMany(limit: number): Promise<Task[]>;
  abstract create(task: NewTask): Promise<Task>;
  /** Deletes a task. Resolves false when no task has this id. */
  abstract delete(id: string): Promise<boolean>;
}
