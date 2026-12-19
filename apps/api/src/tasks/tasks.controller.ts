import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { type CreateTaskInput, createTaskSchema, type TaskDto } from '@task-platform/shared';

import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { toTaskDto } from './task.js';
import { TasksService } from './tasks.service.js';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  async list(): Promise<TaskDto[]> {
    const tasks = await this.tasks.list();
    return tasks.map(toTaskDto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body(new ZodValidationPipe(createTaskSchema)) input: CreateTaskInput,
  ): Promise<TaskDto> {
    return toTaskDto(await this.tasks.create(input));
  }
}
