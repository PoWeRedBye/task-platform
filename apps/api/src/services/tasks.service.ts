import { Inject, Injectable } from '@nestjs/common';

import type { CreateTaskRequestDto } from '../dto/request/index.js';
import { APP_CONFIG, type AppConfig } from '../env-config.js';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';
import type { Task } from '../interfaces/task.interface.js';
import { TasksRepository } from '../repository/tasks.repository.js';

@Injectable()
export class TasksService {
  constructor(
    private readonly repository: TasksRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Lists the user's tasks newest first, capped by TASKS_LIST_LIMIT to bound response size. */
  async list(user: AuthenticatedUser): Promise<Task[]> {
    return this.repository.findMany(user.id, this.config.TASKS_LIST_LIMIT);
  }

  /** Input is already validated and trimmed by CreateTaskRequestDto at the HTTP boundary. */
  async create(user: AuthenticatedUser, input: CreateTaskRequestDto): Promise<Task> {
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
