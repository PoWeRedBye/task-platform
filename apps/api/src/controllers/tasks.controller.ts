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
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CreateTaskRequestDto, TaskIdRequestDto } from '../dto/request/index.js';
import { ApiErrorResponseDto, TaskResponseDto } from '../dto/response/index.js';
import type { AuthenticatedUser } from '../interfaces/index.js';
import { TasksService } from '../services/index.js';

@ApiTags('tasks')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'Missing, invalid or expired access token',
  type: ApiErrorResponseDto,
})
@ApiServiceUnavailableResponse({ description: 'Database unavailable', type: ApiErrorResponseDto })
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @ApiOperation({ operationId: 'listTasks', summary: "List the caller's tasks, newest first" })
  @ApiOkResponse({ type: [TaskResponseDto] })
  async list(@CurrentUser() user: AuthenticatedUser): Promise<TaskResponseDto[]> {
    const tasks = await this.tasks.list(user);
    return tasks.map((task) => TaskResponseDto.fromDomain(task));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ operationId: 'createTask', summary: 'Create a task' })
  @ApiCreatedResponse({ type: TaskResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed', type: ApiErrorResponseDto })
  @ApiPayloadTooLargeResponse({ description: 'Body above 10 KB', type: ApiErrorResponseDto })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateTaskRequestDto,
  ): Promise<TaskResponseDto> {
    return TaskResponseDto.fromDomain(await this.tasks.create(user, input));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteTask', summary: "Delete one of the caller's tasks" })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({
    description: "No such task among the caller's tasks (another user's task included)",
    type: ApiErrorResponseDto,
  })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param() { id }: TaskIdRequestDto,
  ): Promise<void> {
    const deleted = await this.tasks.delete(user, id);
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
