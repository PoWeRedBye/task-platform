import { jest } from '@jest/globals';

import { DatabaseUnavailableError } from '../common/errors/index.js';
import type { PrismaService } from '../database/index.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaTasksRepository } from './prisma-tasks.repository.js';

const owner = 'user-sub-1';

const row = {
  id: '65f000000000000000000001',
  title: 'Persisted',
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

function setup() {
  const task = {
    findMany: jest.fn<() => Promise<unknown>>(),
    deleteMany: jest.fn<() => Promise<unknown>>(),
    create: jest.fn<() => Promise<unknown>>(),
  };
  const prisma = { task } as unknown as PrismaService;
  return { task, repository: new PrismaTasksRepository(prisma) };
}

function knownError(code: string, message = 'failure'): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: 'test' });
}

describe('PrismaTasksRepository', () => {
  it("queries only the owner's tasks, newest first, with a limit and explicit fields", async () => {
    const { task, repository } = setup();
    task.findMany.mockResolvedValue([row]);

    await expect(repository.findMany(owner, 10)).resolves.toEqual([row]);
    expect(task.findMany).toHaveBeenCalledWith({
      where: { ownerId: owner },
      select: { id: true, title: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  });

  it('creates a task with only the owner and title', async () => {
    const { task, repository } = setup();
    task.create.mockResolvedValue(row);

    await expect(repository.create({ ownerId: owner, title: 'Persisted' })).resolves.toEqual(row);
    expect(task.create).toHaveBeenCalledWith({
      data: { ownerId: owner, title: 'Persisted' },
      select: { id: true, title: true, createdAt: true },
    });
  });

  it('translates connectivity failures into DatabaseUnavailableError', async () => {
    const { task, repository } = setup();
    const cause = new Prisma.PrismaClientInitializationError('cannot connect', 'test');
    task.findMany.mockRejectedValue(cause);

    await expect(repository.findMany(owner, 1)).rejects.toBeInstanceOf(DatabaseUnavailableError);
    await expect(repository.findMany(owner, 1)).rejects.toMatchObject({ cause });
  });

  it('deletes by id and owner and reports whether a task was removed', async () => {
    const { task, repository } = setup();
    task.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await expect(repository.delete(owner, row.id)).resolves.toBe(true);
    await expect(repository.delete(owner, row.id)).resolves.toBe(false);
    // Another user's task does not match the filter, so it is reported as not found.
    expect(task.deleteMany).toHaveBeenCalledWith({ where: { id: row.id, ownerId: owner } });
  });

  it('translates connectivity failures on delete', async () => {
    const { task, repository } = setup();
    task.deleteMany.mockRejectedValue(new Prisma.PrismaClientInitializationError('down', 'test'));
    await expect(repository.delete(owner, row.id)).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it('rethrows other errors unchanged', async () => {
    const { task, repository } = setup();
    const error = knownError('P2002', 'Unique constraint failed');
    task.create.mockRejectedValue(error);
    await expect(repository.create({ ownerId: owner, title: 'x' })).rejects.toBe(error);
  });
});

describe('PrismaTasksRepository database outages', () => {
  it.each([
    ['initialization error', new Prisma.PrismaClientInitializationError('x', 'test')],
    ['P1001 cannot reach server', knownError('P1001')],
    ['P1017 server closed connection', knownError('P1017')],
    [
      'Mongo server selection timeout',
      knownError(
        'P2010',
        'Raw query failed. Message: `Kind: Server selection timeout: No available servers`',
      ),
    ],
  ])('reports a %s as DatabaseUnavailableError', async (_label, error) => {
    const { task, repository } = setup();
    task.findMany.mockRejectedValue(error);
    await expect(repository.findMany(owner, 10)).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it.each([
    [
      'P2010 unrelated raw query failure',
      knownError('P2010', 'Raw query failed. Message: `Kind: Command failed`'),
    ],
    ['unique constraint violation', knownError('P2002')],
    ['plain error', new Error('Server selection timeout')],
    ['non-error value', 'oops'],
  ])('rethrows a %s unchanged', async (_label, error) => {
    const { task, repository } = setup();
    task.findMany.mockRejectedValue(error);
    await expect(repository.findMany(owner, 10)).rejects.toBe(error);
  });
});
