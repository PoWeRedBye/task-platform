import { Inject, Injectable } from '@nestjs/common';
import type { CreateTaskInput } from '@task-platform/shared';

import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { Task } from './task.js';
import { TasksRepository } from './tasks.repository.js';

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

  /** Input is already validated and trimmed by the shared schema at the HTTP boundary. */
  async create(input: CreateTaskInput): Promise<Task> {
    return this.repository.create({ title: input.title });
  }
}
