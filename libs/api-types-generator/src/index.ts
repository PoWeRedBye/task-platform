import openApiDocument from '../openapi/task-platform-api.json' with { type: 'json' };
import type { components } from './task-platform-open-api-schema.js';

export type { components, operations, paths } from './task-platform-open-api-schema.js';
export { HealthStatus } from './task-platform-open-api-schema.js';

type Schemas = components['schemas'];

export type TaskDto = Schemas['TaskResponseDto'];
export type CreateTaskRequest = Schemas['CreateTaskRequestDto'];
export type HealthResponse = Schemas['HealthResponseDto'];
export type ApiErrorResponse = Schemas['ApiErrorResponseDto'];
export type ValidationIssue = Schemas['ValidationIssueDto'];

/**
 * Contract limits read from the generated OpenAPI document (source: the API's DTO decorators),
 * so client-side checks cannot drift from server-side validation.
 */
export const TASK_TITLE_MAX_LENGTH: number =
  openApiDocument.components.schemas.CreateTaskRequestDto.properties.title.maxLength;
