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
  Query,
  Res,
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
import type { Response } from 'express';

import type { AuthenticatedUser } from '@task-platform/nest-common';
import { ApiErrorResponseDto, CurrentUser } from '@task-platform/nest-common';

import { encodeTaskCursor } from '../common/pagination/index.js';
import {
  CreateTaskRequestDto,
  ListTasksRequestDto,
  TaskIdRequestDto,
} from '../dto/request/index.js';
import { TaskResponseDto } from '../dto/response/index.js';
import { TasksService } from '../services/index.js';

const NEXT_CURSOR_HEADER = 'x-next-cursor';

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
  @ApiOperation({
    operationId: 'listTasks',
    summary: "One page of the caller's tasks, newest first",
  })
  @ApiOkResponse({
    type: [TaskResponseDto],
    headers: {
      [NEXT_CURSOR_HEADER]: {
        description:
          'Cursor of the next page (pass it as `cursor`). Absent on the last page. Sent in a ' +
          'header so the body stays a plain array of tasks.',
        schema: { type: 'string' },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor', type: ApiErrorResponseDto })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListTasksRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TaskResponseDto[]> {
    const page = await this.tasks.list(user, query.toQuery());
    if (page.next) response.setHeader(NEXT_CURSOR_HEADER, encodeTaskCursor(page.next));
    return page.items.map((task) => TaskResponseDto.fromDomain(task));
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
