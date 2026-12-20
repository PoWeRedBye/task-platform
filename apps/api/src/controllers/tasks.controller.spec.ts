import { jest } from '@jest/globals';
import { Test } from '@nestjs/testing';

import type { AuthenticatedUser } from '../interfaces/index.js';
import { TasksService } from '../services/tasks.service.js';
import { TasksController } from './tasks.controller.js';

const user: AuthenticatedUser = { id: 'user-sub-1' };

describe('TasksController', () => {
  async function setup() {
    const service = {
      list: jest.fn<TasksService['list']>(),
      create: jest.fn<TasksService['create']>(),
      delete: jest.fn<TasksService['delete']>(),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [TasksController],
      providers: [{ provide: TasksService, useValue: service }],
    }).compile();
    return { service, controller: moduleRef.get(TasksController) };
  }

  it('maps domain tasks to DTOs with ISO timestamps', async () => {
    const { service, controller } = await setup();
    service.list.mockResolvedValue([
      { id: 'a1', title: 'One', createdAt: new Date('2026-02-03T04:05:06.000Z') },
    ]);
    await expect(controller.list(user)).resolves.toEqual([
      { id: 'a1', title: 'One', createdAt: '2026-02-03T04:05:06.000Z' },
    ]);
  });

  it('returns an empty array when there are no tasks', async () => {
    const { service, controller } = await setup();
    service.list.mockResolvedValue([]);
    await expect(controller.list(user)).resolves.toEqual([]);
  });

  it('creates a task and returns its DTO', async () => {
    const { service, controller } = await setup();
    service.create.mockResolvedValue({
      id: 'b2',
      title: 'New',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await expect(controller.create(user, { title: 'New' })).resolves.toEqual({
      id: 'b2',
      title: 'New',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(service.create).toHaveBeenCalledWith(user, { title: 'New' });
  });

  it('deletes an existing task', async () => {
    const { service, controller } = await setup();
    service.delete.mockResolvedValue(true);
    await expect(
      controller.remove(user, { id: '6b26e0a6a2cbc872127ed902' }),
    ).resolves.toBeUndefined();
    expect(service.delete).toHaveBeenCalledWith(user, '6b26e0a6a2cbc872127ed902');
  });

  it('throws 404 in the API error shape when the task does not exist', async () => {
    const { service, controller } = await setup();
    service.delete.mockResolvedValue(false);
    await expect(controller.remove(user, { id: '6b26e0a6a2cbc872127ed902' })).rejects.toMatchObject(
      {
        response: { statusCode: 404, error: 'Not Found', message: 'Task not found' },
      },
    );
  });
});
