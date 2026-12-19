import { jest } from '@jest/globals';
import { Test } from '@nestjs/testing';

import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';

describe('TasksController', () => {
  async function setup() {
    const service = {
      list: jest.fn<TasksService['list']>(),
      create: jest.fn<TasksService['create']>(),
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
    await expect(controller.list()).resolves.toEqual([
      { id: 'a1', title: 'One', createdAt: '2026-02-03T04:05:06.000Z' },
    ]);
  });

  it('returns an empty array when there are no tasks', async () => {
    const { service, controller } = await setup();
    service.list.mockResolvedValue([]);
    await expect(controller.list()).resolves.toEqual([]);
  });

  it('creates a task and returns its DTO', async () => {
    const { service, controller } = await setup();
    service.create.mockResolvedValue({
      id: 'b2',
      title: 'New',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await expect(controller.create({ title: 'New' })).resolves.toEqual({
      id: 'b2',
      title: 'New',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(service.create).toHaveBeenCalledWith({ title: 'New' });
  });
});
