import { Injectable } from '@nestjs/common';

import { withDatabaseErrors } from '@task-platform/nest-common';

import { PrismaService } from '../database/index.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { NewTask, Task, TaskPageQuery } from '../interfaces/index.js';
import { TasksRepository } from './tasks.repository.js';

const taskSelect = { id: true, title: true, createdAt: true } satisfies Prisma.TaskSelect;

@Injectable()
export class PrismaTasksRepository extends TasksRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findPage(ownerId: string, { limit, after }: TaskPageQuery): Promise<Task[]> {
    // Keyset pagination: everything strictly after the cursor in (createdAt, id) descending
    // order, so pages never skip or repeat a task when tasks are added or deleted in between.
    const where: Prisma.TaskWhereInput = after
      ? {
          ownerId,
          OR: [
            { createdAt: { lt: after.createdAt } },
            { createdAt: after.createdAt, id: { lt: after.id } },
          ],
        }
      : { ownerId };
    return withDatabaseErrors(() =>
      this.prisma.task.findMany({
        where,
        select: taskSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      }),
    );
  }

  async create(task: NewTask): Promise<Task> {
    return withDatabaseErrors(() =>
      this.prisma.task.create({
        data: { ownerId: task.ownerId, title: task.title },
        select: taskSelect,
      }),
    );
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    // deleteMany reports a count instead of throwing when nothing matches. Matching on both id
    // and owner makes another user's task indistinguishable from a missing one.
    const result = await withDatabaseErrors(() =>
      this.prisma.task.deleteMany({ where: { id, ownerId } }),
    );
    return result.count > 0;
  }
}
