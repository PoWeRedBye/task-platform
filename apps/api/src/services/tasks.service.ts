import { Inject, Injectable } from '@nestjs/common';

import type { CreateTaskRequestDto } from '../dto/request/index.js';
import { APP_CONFIG, type AppConfig } from '../env-config.js';
import type { Task } from '../interfaces/task.interface.js';
import { TasksRepository } from '../repository/tasks.repository.js';

@Injectable()
export class TasksService {
  constructor(
    private readonly repository: TasksRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Lists tasks newest first, capped by TASKS_LIST_LIMIT to bound response size. */
  async list(): Promise<Task[]> {
    return this.repository.findMany(this.config.TASKS_LIST_LIMIT);
  }

  /** Input is already validated and trimmed by CreateTaskRequestDto at the HTTP boundary. */
  async create(input: CreateTaskRequestDto): Promise<Task> {
    return this.repository.create({ title: input.title });
  }

  /** Resolves false when the task does not exist (already deleted or never created). */
  async delete(id: string): Promise<boolean> {
    return this.repository.delete(id);
  }
}
