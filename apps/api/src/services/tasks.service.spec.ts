import { jest } from '@jest/globals';

import type { AuthenticatedUser } from '@task-platform/nest-common';

import type { Task } from '../interfaces/index.js';
import type { TasksRepository } from '../repository/index.js';
import { TasksService } from './tasks.service.js';

const user: AuthenticatedUser = { id: 'user-sub-1' };

function makeTask(n: number): Task {
  return {
    id: `0194f000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`,
    title: `Task ${String(n)}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 60 - n)),
  };
}

const task = makeTask(1);

function setup() {
  const repository = {
    findPage: jest.fn<TasksRepository['findPage']>(),
    create: jest.fn<TasksRepository['create']>(),
    delete: jest.fn<TasksRepository['delete']>(),
  };
  return { repository, service: new TasksService(repository) };
}

describe('TasksService', () => {
  it('asks for one task more than the page to learn whether another page follows', async () => {
    const { repository, service } = setup();
    const after = {
      createdAt: new Date('2026-02-01T00:00:00Z'),
      id: '019465f0-0000-7000-8000-00000000ff00',
    };
    repository.findPage.mockResolvedValue([]);

    await service.list(user, { limit: 2, after });

    expect(repository.findPage).toHaveBeenCalledWith(user.id, { limit: 3, after });
  });

  it('returns a full page with the cursor of its last task when more tasks follow', async () => {
    const { repository, service } = setup();
    repository.findPage.mockResolvedValue([makeTask(1), makeTask(2), makeTask(3)]);

    await expect(service.list(user, { limit: 2, after: null })).resolves.toEqual({
      items: [makeTask(1), makeTask(2)],
      next: { createdAt: makeTask(2).createdAt, id: makeTask(2).id },
    });
  });

  it.each([
    ['exactly fills the page', 2],
    ['is shorter than the page', 1],
  ])('returns no cursor when the last page %s', async (_case, found) => {
    const { repository, service } = setup();
    const tasks = [makeTask(1), makeTask(2)].slice(0, found);
    repository.findPage.mockResolvedValue(tasks);

    await expect(service.list(user, { limit: 2, after: null })).resolves.toEqual({
      items: tasks,
      next: null,
    });
  });

  it('returns an empty page when there are no tasks', async () => {
    const { repository, service } = setup();
    repository.findPage.mockResolvedValue([]);
    await expect(service.list(user, { limit: 20, after: null })).resolves.toEqual({
      items: [],
      next: null,
    });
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
