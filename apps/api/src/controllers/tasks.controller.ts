import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';

import { CreateTaskRequestDto, TaskIdRequestDto } from '../dto/request/index.js';
import { ApiErrorResponseDto, TaskResponseDto } from '../dto/response/index.js';
import { TasksService } from '../services/index.js';

@ApiTags('tasks')
@ApiServiceUnavailableResponse({ description: 'Database unavailable', type: ApiErrorResponseDto })
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @ApiOperation({ operationId: 'listTasks', summary: 'List tasks, newest first' })
  @ApiOkResponse({ type: [TaskResponseDto] })
  async list(): Promise<TaskResponseDto[]> {
    const tasks = await this.tasks.list();
    return tasks.map((task) => TaskResponseDto.fromDomain(task));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ operationId: 'createTask', summary: 'Create a task' })
  @ApiCreatedResponse({ type: TaskResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed', type: ApiErrorResponseDto })
  @ApiPayloadTooLargeResponse({ description: 'Body above 10 KB', type: ApiErrorResponseDto })
  async create(@Body() input: CreateTaskRequestDto): Promise<TaskResponseDto> {
    return TaskResponseDto.fromDomain(await this.tasks.create(input));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteTask', summary: 'Delete a task' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ description: 'Task not found', type: ApiErrorResponseDto })
  async remove(@Param() { id }: TaskIdRequestDto): Promise<void> {
    const deleted = await this.tasks.delete(id);
    if (!deleted) {
      const body: ApiErrorResponseDto = {
        statusCode: HttpStatus.NOT_FOUND,
        error: 'Not Found',
        message: 'Task not found',
      };
      throw new NotFoundException(body);
    }
  }
}
