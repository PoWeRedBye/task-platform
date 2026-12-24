import { jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { Response } from 'express';

import type { AuthenticatedUser } from '@task-platform/nest-common';

import { decodeTaskCursor } from '../common/pagination/index.js';
import { ListTasksRequestDto } from '../dto/request/index.js';
import { TasksService } from '../services/index.js';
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

  function fakeResponse() {
    const setHeader = jest.fn();
    return { setHeader, response: { setHeader } as unknown as Response };
  }

  it('lists one page of the default size and maps tasks to DTOs with ISO timestamps', async () => {
    const { service, controller } = await setup();
    const { setHeader, response } = fakeResponse();
    service.list.mockResolvedValue({
      items: [{ id: 'a1', title: 'One', createdAt: new Date('2026-02-03T04:05:06.000Z') }],
      next: null,
    });

    await expect(controller.list(user, new ListTasksRequestDto(), response)).resolves.toEqual([
      { id: 'a1', title: 'One', createdAt: '2026-02-03T04:05:06.000Z' },
    ]);
    expect(service.list).toHaveBeenCalledWith(user, { limit: 20, after: null });
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('sends the cursor of the next page in the x-next-cursor header', async () => {
    const { service, controller } = await setup();
    const { setHeader, response } = fakeResponse();
    const next = {
      createdAt: new Date('2026-02-03T04:05:06.000Z'),
      id: '01946b26-e0a6-7a2c-8bc8-72127ed90200',
    };
    service.list.mockResolvedValue({ items: [], next });

    await expect(controller.list(user, new ListTasksRequestDto(), response)).resolves.toEqual([]);
    expect(setHeader).toHaveBeenCalledWith('x-next-cursor', expect.any(String));
    const [[, cursor]] = setHeader.mock.calls as [[string, string]];
    expect(decodeTaskCursor(cursor)).toEqual(next);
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
      controller.remove(user, { id: '01946b26-e0a6-7a2c-8bc8-72127ed90200' }),
    ).resolves.toBeUndefined();
    expect(service.delete).toHaveBeenCalledWith(user, '01946b26-e0a6-7a2c-8bc8-72127ed90200');
  });

  it('throws 404 in the API error shape when the task does not exist', async () => {
    const { service, controller } = await setup();
    service.delete.mockResolvedValue(false);
    await expect(
      controller.remove(user, { id: '01946b26-e0a6-7a2c-8bc8-72127ed90200' }),
    ).rejects.toMatchObject({
      response: { statusCode: 404, error: 'Not Found', message: 'Task not found' },
    });
  });
});
