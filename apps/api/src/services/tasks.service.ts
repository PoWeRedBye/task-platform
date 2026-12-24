import { Injectable } from '@nestjs/common';

import type { AuthenticatedUser } from '@task-platform/nest-common';

import type { CreateTaskInput, Task, TaskPage, TaskPageQuery } from '../interfaces/index.js';
import { TasksRepository } from '../repository/index.js';

@Injectable()
export class TasksService {
  constructor(private readonly repository: TasksRepository) {}

  /** One page of the user's tasks, newest first, with the cursor of the next page if any. */
  async list(user: AuthenticatedUser, query: TaskPageQuery): Promise<TaskPage> {
    // One task more than asked tells whether another page follows, without a count query.
    const found = await this.repository.findPage(user.id, { ...query, limit: query.limit + 1 });
    const items = found.slice(0, query.limit);
    const last = items.at(-1);
    const next =
      found.length > query.limit && last ? { createdAt: last.createdAt, id: last.id } : null;
    return { items, next };
  }

  async create(user: AuthenticatedUser, input: CreateTaskInput): Promise<Task> {
    return this.repository.create({ ownerId: user.id, title: input.title });
  }

  /**
   * Resolves false when the user has no such task: already deleted, never created, or owned by
   * someone else (not distinguished, so task ids of other users cannot be probed).
   */
  async delete(user: AuthenticatedUser, id: string): Promise<boolean> {
    return this.repository.delete(user.id, id);
  }
}
