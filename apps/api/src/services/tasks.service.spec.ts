import { jest } from '@jest/globals';

import { TEST_ENV } from '../../test/support/test-env.js';
import { loadConfig } from '../env-config.js';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';
import type { Task } from '../interfaces/task.interface.js';
import type { TasksRepository } from '../repository/tasks.repository.js';
import { TasksService } from './tasks.service.js';

const user: AuthenticatedUser = { id: 'user-sub-1' };

const task: Task = {
  id: '65f000000000000000000001',
  title: 'Write tests',
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

function setup(limit = '25') {
  const repository = {
    findMany: jest.fn<TasksRepository['findMany']>(),
    create: jest.fn<TasksRepository['create']>(),
    delete: jest.fn<TasksRepository['delete']>(),
  };
  const config = loadConfig({ ...TEST_ENV, TASKS_LIST_LIMIT: limit });
  return { repository, service: new TasksService(repository, config) };
}

describe('TasksService', () => {
  it("lists the user's tasks using the configured limit", async () => {
    const { repository, service } = setup('25');
    repository.findMany.mockResolvedValue([task]);

    await expect(service.list(user)).resolves.toEqual([task]);
    expect(repository.findMany).toHaveBeenCalledWith(user.id, 25);
  });

  it('returns an empty list when there are no tasks', async () => {
    const { repository, service } = setup();
    repository.findMany.mockResolvedValue([]);
    await expect(service.list(user)).resolves.toEqual([]);
  });

  it('creates a task owned by the user with the validated title only', async () => {
    const { repository, service } = setup();
    repository.create.mockResolvedValue(task);

    await expect(service.create(user, { title: 'Write tests' })).resolves.toBe(task);
    expect(repository.create).toHaveBeenCalledWith({ ownerId: user.id, title: 'Write tests' });
  });

  it('propagates repository failures', async () => {
    const { repository, service } = setup();
    repository.create.mockRejectedValue(new Error('write failed'));
    await expect(service.create(user, { title: 'x' })).rejects.toThrow('write failed');
  });
});

describe('TasksService.delete', () => {
  it.each([true, false])('returns the repository result (%s)', async (deleted) => {
    const { repository, service } = setup();
    repository.delete.mockResolvedValue(deleted);

    await expect(service.delete(user, task.id)).resolves.toBe(deleted);
    expect(repository.delete).toHaveBeenCalledWith(user.id, task.id);
  });
});
