import { Injectable } from '@nestjs/common';

import { DatabaseUnavailableError } from '../common/errors/index.js';
import { PrismaService } from '../database/index.js';
import { Prisma } from '../generated/prisma/client.js';
import type { NewTask, Task, TaskPageQuery } from '../interfaces/index.js';
import { TasksRepository } from './tasks.repository.js';

const taskSelect = { id: true, title: true, createdAt: true } satisfies Prisma.TaskSelect;

/**
 * Prisma error codes that mean "cannot use the database right now" (checked with the pg adapter:
 * a refused connection or unknown host is P1001, wrong credentials P1000): authentication failed,
 * server unreachable, timed out, operation timed out, connection closed, pool timeout.
 */
const CONNECTIVITY_ERROR_CODES = new Set(['P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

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
    return this.run(() =>
      this.prisma.task.findMany({
        where,
        select: taskSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      }),
    );
  }

  async create(task: NewTask): Promise<Task> {
    return this.run(() =>
      this.prisma.task.create({
        data: { ownerId: task.ownerId, title: task.title },
        select: taskSelect,
      }),
    );
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    // deleteMany reports a count instead of throwing when nothing matches. Matching on both id
    // and owner makes another user's task indistinguishable from a missing one.
    const result = await this.run(() => this.prisma.task.deleteMany({ where: { id, ownerId } }));
    return result.count > 0;
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (isConnectivityError(error)) throw new DatabaseUnavailableError({ cause: error });
      throw error;
    }
  }
}

function isConnectivityError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientInitializationError ||
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      CONNECTIVITY_ERROR_CODES.has(error.code))
  );
}
